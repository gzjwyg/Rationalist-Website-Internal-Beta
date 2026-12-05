// /lab/comms/ entry: the episode clock, spectrum source, tunnel/static view and HUD, plus ?shot= states.

import type { Tier } from '../types.ts';
import { hasWebGL2, pickTier, savedTier, TIERS } from '../tier.ts';
import type { CommsEpisode } from './data.ts';
import { load, save } from '../store.ts';
import { buildPicker, freqOf, pickChannel, renderChannel } from './channels.ts';
import { createHud, clock, decodeText } from './hud.ts';
import { type Envelope, loadPeaks, peaksEnvelope, pendingEnvelope, shapeOf, syntheticEnvelope } from './peaks.ts';
import { connectEpisode, isMuted, packet, setBed, setMuted, tick, tuning, unlock } from './sfx.ts';
import {
  acquireSpectrum,
  activeBlock,
  BANDS,
  createBandMap,
  foldBins,
  idleSpectrum,
  level,
  SHAPE,
  speakerIndex,
  staticBurst,
  voiceSpectrum,
} from './signal.ts';
import type { Packet, Tunnel } from './tunnel.ts';
import { startArrival } from '../warp-arrive.ts';
import { coach, mountHelp } from '../ui/coach.ts';
import { pacer } from '../pace.ts';

const $ = (id: string) => document.getElementById(id)!;
const body = document.body;
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const frozen = !!shot;
const channels: CommsEpisode[] = JSON.parse($('cm-data').textContent!).channels;
const ep = pickChannel(channels, params.get('ep'));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const staticMode = params.has('static') || shot === 'static' || (!frozen && reduced) || !hasWebGL2();
const forcedTier = TIERS.includes(params.get('tier') as Tier) ? (params.get('tier') as Tier) : null;
let tier: Tier = forcedTier ?? (frozen ? 'medium' : pickTier());
const showStats = params.get('stats') === '1';
// Arriving by warp from /lab/: the overlay covers the load and lifts once the tunnel is drawn.
const arrival = startArrival({ label: '深空通讯 · COMMS', reduced, colors: ['#f0fbff', '#9fe9ff', '#2fdcff', '#ffb020'] });

const RATE_PLAY = 12;
const RATE_IDLE = 6;
const SEEK_SECONDS = 0.85;
// "Acquiring signal" entry: sweep and static, lock-on at LOCK_U, title decodes from TITLE_U.
const ACQ_SECONDS = 2.2;
const LOCK_U = 0.55;
const TITLE_U = 0.6;
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

async function main() {
  if (!ep) {
    body.dataset.ready = '1';
    void arrival?.play();
    return;
  }
  if (ep !== channels[0]) renderChannel(ep);
  const blocks = ep.blocks;
  let duration = ep.duration || (blocks.at(-1)?.start ?? 0) + 10;
  const audio = $('cm-audio') as HTMLAudioElement;
  if (staticMode) body.classList.add('is-static');

  // ---- Clock and transport -----------------------------------------------------------
  let playing = false;
  let sim = false; // audio unavailable: run the clock ourselves with the synthetic voice
  let simT = 0;
  let analyser: AnalyserNode | null = null;
  let bins: Uint8Array<ArrayBuffer> | null = null;
  let bandMap: Int32Array | null = null;
  let seekLeft = 0;
  let lastK = -2;
  let flash = 0;
  let flashSpk = 0;
  let tunnel: Tunnel | null = null;
  let started = false; // nothing has been received until the first play or seek
  let acq: number | null = null; // 0..1 while acquiring the signal
  let titleFin: (() => void)[] = [];
  const titles = ['cm-title', 'cm-title-en'].map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
  const pill = document.getElementById('cm-receive');

  // ---- How to use: gesture row and first-visit guide ------------------------------------
  const touch = matchMedia('(pointer: coarse)').matches;
  $('cm-hint').innerHTML = touch
    ? '<span>点按 ▶ 播放</span><span>点按 进度条 或 记录 跳转</span>'
    : '<span><kbd>空格</kbd> 播放 / 暂停</span><span>点击 进度条 或 菱形 跳转</span><span>点击 右侧记录 跳到那一段</span>';
  const rectOf = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };
  const guide = coach('comms', [
    { target: '#cm-title', title: '深空通讯', body: '这是播客栏目的实验入口。每一集节目是一段从深空传来的信号，中央的隧道随声音起伏。' },
    { target: () => rectOf(pill && !pill.hidden ? pill : $('cm-play')), title: '开始接收', body: '点「接收」或左下角的 ▶ 开始播放，也可以按空格键。声音在第一次点击后才会响。' },
    { target: '#cm-scrub', title: '跳到任意一段', body: '进度条上的每个菱形是一段对话，点击或拖动就能跳过去。' },
    { target: '#cm-panel', title: '接收记录', body: '中英对照的文字稿随播放逐段出现，点任意一段跳到那里。想看完整文稿或其他节目，用左上角的「播客 →」。' },
  ], { chrome: ['.cm-top', '.cm-meters', '.cm-tools', '.cm-freqs', '.cm-fall', '#cm-panel', '.cm-hint'], toggleIn: '.cm-tools' });
  mountHelp(() => guide.start());
  let arrived = !arrival;
  const chan = freqOf(channels.indexOf(ep));
  const now = () => (sim ? simT : audio.currentTime || 0);

  const hud = createHud(ep, seek);
  const setDur = (d: number) => {
    if (!isFinite(d) || d <= 0) return;
    duration = d;
    hud.setDuration(d);
  };
  audio.addEventListener('loadedmetadata', () => setDur(audio.duration));
  audio.addEventListener('ended', () => setPlaying(false));
  audio.addEventListener('error', () => (sim = true));

  // ---- Waveform: decoded peaks; the voice model only if decoding fails ------------------
  const peaksP = loadPeaks(ep.audio);

  function setPlaying(p: boolean) {
    playing = p;
    body.dataset.playing = p ? '1' : '0';
    $('cm-play').setAttribute('aria-label', p ? '暂停' : '播放');
    setBed(!p);
  }

  async function toggle() {
    unlock();
    endAcquire();
    if (pill) pill.hidden = true;
    if (playing) {
      if (!sim) audio.pause();
      setPlaying(false);
      tick(0.7);
      return;
    }
    tick(1.1);
    if (!sim && !analyser) {
      analyser = connectEpisode(audio);
      if (analyser) {
        bins = new Uint8Array(analyser.frequencyBinCount);
        bandMap = createBandMap(analyser.frequencyBinCount, analyser.context.sampleRate);
      }
    }
    if (!sim) {
      try {
        await audio.play();
      } catch {
        sim = true;
      }
    }
    if (sim && simT >= duration - 0.1) simT = 0;
    started = true;
    setPlaying(true);
  }

  function seek(t: number) {
    unlock();
    endAcquire();
    if (pill) pill.hidden = true;
    t = Math.max(0, Math.min(duration - 0.05, t));
    const dir = t >= now() ? 1 : -1;
    if (sim) simT = t;
    else audio.currentTime = t;
    simT = t;
    seekLeft = SEEK_SECONDS;
    started = true;
    tunnel?.warp(dir);
    tuning(dir, SEEK_SECONDS);
    const k = activeBlock(blocks, t);
    lastK = k;
    hud.log(k, true);
  }

  $('cm-play').addEventListener('click', () => void toggle());
  pill?.addEventListener('click', () => void toggle());
  document.addEventListener('keydown', (e) => {
    if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      void toggle();
    }
  });
  const gesture = () => {
    unlock();
    setBed(!playing);
  };
  document.addEventListener('pointerdown', gesture, { once: true });
  document.addEventListener('keydown', gesture, { once: true });
  const soundBtn = $('cm-sound');
  const paintSound = () => {
    soundBtn.setAttribute('aria-pressed', String(isMuted()));
    soundBtn.querySelector('b')!.textContent = isMuted() ? '关' : '开';
  };
  paintSound();
  soundBtn.addEventListener('click', () => {
    setMuted(!isMuted());
    paintSound();
    tick();
  });

  // ---- View: tunnel or static ---------------------------------------------------------
  let staticView: ReturnType<typeof import('./static2d.ts').createStaticView> | null = null;
  if (!staticMode) {
    try {
      const { createTunnel } = await import('./tunnel.ts');
      tunnel = createTunnel($('cm-world'), $('cm-labels'), tier, frozen);
    } catch (err) {
      console.warn('[comms] WebGL2 tunnel unavailable, using static view', err);
      body.classList.add('is-static');
    }
  }
  if (!tunnel) {
    const { createStaticView } = await import('./static2d.ts');
    staticView = createStaticView($('cm-static'), ep, duration, pendingEnvelope(), seek);
    $('cm-static-link').textContent = '切换 3D';
    ($('cm-static-link') as HTMLAnchorElement).href = location.pathname;
  }
  addEventListener('resize', () => tunnel?.resize());

  const packets: Packet[] = blocks.map((b, i) => ({
    dt: 0,
    n: i + 1,
    speaker: speakerIndex(blocks, i),
    label: `PKT ${String(i + 1).padStart(2, '0')} · ${clock(b.start)}`,
    shape: new Array<number>(SHAPE).fill(0),
  }));
  function applyEnvelope(e: Envelope) {
    packets.forEach((p, i) => (p.shape = shapeOf(e, blocks[i].start, blocks[i + 1]?.start ?? duration, SHAPE)));
    hud.setEnvelope(e);
    staticView?.setEnvelope(e, duration);
  }
  const usePeaks = (p: Awaited<typeof peaksP>) => {
    if (p) setDur(p.duration);
    applyEnvelope(p ? peaksEnvelope(p) : syntheticEnvelope(blocks, duration));
  };

  // ---- Acquiring signal ---------------------------------------------------------------
  function setAcq(u: number) {
    const prev = acq ?? 0;
    acq = u;
    if (prev < LOCK_U && u >= LOCK_U) {
      flash = 1;
      flashSpk = 0;
      body.classList.add('is-lock');
    }
    if (prev < TITLE_U && u >= TITLE_U && !frozen) titleFin = titles.map((el) => decodeText(el, 800));
    if (u >= 1) endAcquire();
  }
  function startAcquire() {
    body.classList.add('is-acquiring');
    titles.forEach((el) => (el.textContent = ''));
    setAcq(0);
  }
  function endAcquire() {
    if (acq === null) return;
    acq = null;
    titleFin.forEach((f) => f());
    titles.forEach((el) => (el.textContent = el.dataset.text ?? ''));
    body.classList.remove('is-acquiring');
    save('comms-tuned', '1');
    showPill();
  }
  function showPill() {
    if (pill && !started && tunnel) pill.hidden = false;
    if (arrived) guide.maybeStart();
  }

  buildPicker(channels, ep, (href) => {
    unlock();
    tuning(1, 0.6);
    tunnel?.warp(1);
    seekLeft = 0.6;
    setTimeout(() => (location.href = href), 550);
  });
  const row = new Uint8Array(BANDS);
  let tint = 0;
  let wall = 0;

  function burst(k: number, spk: number, at?: number) {
    flash = 1;
    flashSpk = spk;
    const b = $('cm-burst');
    $('cm-burst-text').textContent = `PKT ${String(k + 1).padStart(2, '0')} 已接收 · RECEIVED`;
    b.classList.remove('is-on');
    void b.offsetWidth;
    b.classList.add('is-on');
    if (at !== undefined) {
      // Frozen: hold the ring mid-expansion.
      b.querySelectorAll<HTMLElement>('i, span').forEach((e) => {
        e.style.animationDelay = `-${at}s`;
        e.style.animationPlayState = 'paused';
      });
      return;
    }
    packet(spk);
    // A shard flies from the tunnel mouth into the log row.
    const w = $('cm-world').getBoundingClientRect();
    const to = hud.centerOf(k);
    if (!to) return;
    const s = document.createElement('i');
    s.className = 'cm-shard';
    s.style.left = `${w.left + w.width / 2}px`;
    s.style.top = `${w.top + w.height / 2}px`;
    document.body.append(s);
    requestAnimationFrame(() => {
      s.style.transform = `translate(${to.x - w.left - w.width / 2}px, ${to.y - w.top - w.height / 2}px) scale(0.6)`;
      s.style.opacity = '0.2';
    });
    setTimeout(() => s.remove(), 650);
  }

  /** One step of the whole receiver at time t. */
  function step(dt: number, t: number) {
    const k = started ? activeBlock(blocks, t) : -1;
    const spk = speakerIndex(blocks, k);
    let modeText = 'STANDBY';
    let freqText: string | undefined;
    if (acq !== null) {
      acquireSpectrum(wall, acq, row);
      const sweep = Math.min(1, acq / LOCK_U);
      modeText = acq < LOCK_U ? 'SCANNING' : 'LOCK ON';
      freqText = acq < LOCK_U ? `SCAN ${(88 + (Number(chan) - 88) * (1 - (1 - sweep) ** 3)).toFixed(1)} MHz` : `LOCKED · ${chan} MHz`;
    } else if (seekLeft > 0) {
      staticBurst(wall, row);
      modeText = 'RETUNING';
    } else if (playing && !sim && analyser && bins && bandMap) {
      analyser.getByteFrequencyData(bins);
      foldBins(bins, bandMap, row);
      modeText = 'RECEIVING';
    } else if (playing) {
      voiceSpectrum(t, blocks, duration, row);
      modeText = 'SIM SIGNAL';
    } else {
      idleSpectrum(wall, row);
      if (t > 0) modeText = 'PAUSED';
    }
    const lv = level(row);
    if (k !== lastK) {
      if (playing && k > lastK && k >= 0 && t - blocks[k].start < 0.6) {
        burst(k, spk);
        hud.log(k, true);
      } else hud.log(k, false);
      lastK = k;
    }
    if (k >= 0) body.dataset.speaker = String(spk);
    tint += ((k >= 0 ? spk : 0) - tint) * Math.min(1, dt * 3);
    // Before the first play everything waits at the vanishing point.
    for (let i = 0; i < blocks.length; i++) packets[i].dt = started ? blocks[i].start - t : 1e4 + blocks[i].start;
    tunnel?.frame(dt, {
      row,
      speaker: spk,
      noisy: seekLeft > 0,
      rate: acq !== null ? RATE_IDLE + RATE_PLAY * 2 * (1 - acq) : playing ? RATE_PLAY : RATE_IDLE,
      tint,
      level: lv,
      packets,
      flash,
      flashSpeaker: flashSpk,
    });
    staticView?.update(t);
    hud.update({ t, dt, level: lv, speaker: spk, row, playing, mode: modeText, sweep: acq ?? undefined, freq: freqText });
    flash = Math.max(0, flash - dt * 2.2);
    seekLeft = Math.max(0, seekLeft - dt);
  }

  if (frozen) {
    // Shots draw the real waveform: wait for the decode (or its failure).
    usePeaks(await Promise.race([peaksP, new Promise<null>((r) => setTimeout(() => r(null), 30000))]));
    return runShot(shot!, step);
  }
  void peaksP.then(usePeaks);

  // ---- Loop, stats, auto tier ---------------------------------------------------------
  const statsEl = $('cm-stats');
  statsEl.hidden = !showStats;
  const times: number[] = [];
  let last = performance.now();
  let raf = 0;
  let probeStart = last;
  const autoTier = !forcedTier && !savedTier();
  let statAt = 0;
  const pace = pacer(() => playing);
  const loop = (ts: number) => {
    raf = requestAnimationFrame(loop);
    if (!pace(ts)) return;
    const ms = ts - last;
    last = ts;
    const dt = Math.min(0.1, ms / 1000);
    wall += dt;
    // Wall-clock, not the capped dt: a slow first frame must not stretch the entrance.
    if (acq !== null) setAcq(acq + Math.min(0.5, ms / 1000) / ACQ_SECONDS);
    if (playing && sim) {
      simT += dt;
      if (simT >= duration) {
        simT = duration;
        setPlaying(false);
      }
    }
    step(dt, now());
    if (!pace.idle) times.push(ms);
    if (times.length > 180) times.shift();
    const p95 = () => [...times].sort((a, b) => a - b)[Math.floor(times.length * 0.95)] ?? 0;
    if (autoTier && tunnel && ts - probeStart > 3000 && times.length > 60) {
      probeStart = ts;
      if (p95() > 40 && tier !== 'low') {
        tier = 'low';
        tunnel.setTier(tier);
        times.length = 0;
      }
    }
    if (showStats && ts - statAt > 500) {
      statAt = ts;
      const avg = times.reduce((s, v) => s + v, 0) / times.length;
      statsEl.textContent = `FPS   ${(1000 / avg).toFixed(0)}\np95   ${p95().toFixed(1)} ms\nTIER  ${tunnel ? tier : 'static'}\nCALLS ${tunnel?.drawCalls() ?? 0}`;
    }
  };
  const start = () => {
    last = performance.now();
    raf = requestAnimationFrame(loop);
  };
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    if (!document.hidden) start();
  });
  if (tunnel) tunnel.fill(RATE_IDLE, (age, r) => (idleSpectrum(-age, r), { speaker: 0, noisy: false }));
  hud.fillFall((age, r) => (idleSpectrum(-age, r), 0));
  hud.log(-1, false);
  if (staticView) {
    // Reduced motion: a still page; the playhead and log still follow the audio.
    const tickStatic = () => {
      step(0.25, now());
      if (playing && sim) simT += 0.25;
    };
    setInterval(tickStatic, 250);
    tickStatic();
    if (arrived) guide.maybeStart();
  } else {
    // First visit: acquire the signal. Arriving by warp, or returning, goes straight to standby.
    if (tunnel && !arrival && (params.get('acquire') === '1' || load('comms-tuned') !== '1')) startAcquire();
    else showPill();
    start();
  }
  body.dataset.ready = '1';
  if (arrival)
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        void arrival.play().then(() => {
          arrived = true;
          if (acq === null) guide.maybeStart();
        }),
      ),
    );

  // ---- Screenshot states --------------------------------------------------------------
  async function runShot(name: string, stepFn: (dt: number, t: number) => void) {
    const defaults: Record<string, number> = { idle: 0, arrive: 0, acquire: 0, playing: 24, packet: 33, seek: 37, 'mobile-playing': 24, static: 24 };
    const t = Number(params.get('t') ?? defaults[name] ?? 24);
    const acquiring = name === 'acquire';
    const u = Math.min(0.99, Number(params.get('u') ?? 0.76));
    const idle = name === 'idle' || name === 'arrive' || acquiring;
    const voiced = (tt: number, r: Uint8Array) => {
      if (tt < 0) {
        idleSpectrum(tt, r);
        return 0;
      }
      voiceSpectrum(tt, blocks, duration, r);
      return speakerIndex(blocks, activeBlock(blocks, tt));
    };
    // Seek: the history is the signal from before the jump.
    const before = name === 'seek' ? Math.max(0, t - 27) : t;
    const fn = (age: number, r: Uint8Array) =>
      acquiring ? (acquireSpectrum(-age, u - age / ACQ_SECONDS, r), 0) : idle ? (idleSpectrum(-age, r), 0) : voiced(before - age, r);
    tunnel?.fill(idle ? RATE_IDLE : RATE_PLAY, (age, r) => ({ speaker: fn(age, r), noisy: false }));
    hud.fillFall(fn);
    simT = t;
    sim = true;
    started = !idle;
    if (!idle) {
      playing = true;
      body.dataset.playing = '1';
    }
    const k = started ? activeBlock(blocks, t) : -1;
    lastK = k;
    if (name === 'packet' && k >= 0) {
      const since = t - blocks[k].start;
      hud.log(k, false, 0.55);
      burst(k, speakerIndex(blocks, k), 0.25 + since);
      flash = Math.max(0, 1 - since * 2);
    } else hud.log(k, false);
    if (acquiring) {
      // Frozen mid lock-on: the reticle, flash and title decode held at phase u.
      body.classList.add('is-acquiring');
      setAcq(u);
      const since = (u - LOCK_U) * ACQ_SECONDS;
      flash = Math.max(0, 1 - since * 2.2);
      $('cm-lock').querySelectorAll<HTMLElement>('i, span').forEach((e) => {
        e.style.animationDelay = `-${Math.max(0, since)}s`;
        e.style.animationPlayState = 'paused';
      });
      titles.forEach((el) => decodeText(el, 0, false, Math.max(0, (u - TITLE_U) / (1 - TITLE_U))));
      wall = 3.7;
    } else if (idle) showPill();
    if (name === 'seek') {
      tunnel?.warp(1, 0.45);
      seekLeft = 0.4;
      hud.log(k, false, 0.3);
    }
    await frame();
    stepFn(0, t);
    if (name === 'seek') $('cm-mode').textContent = 'RETUNING';
    await frame();
    await frame();
    body.dataset.ready = '1';
  }
}

void main();
