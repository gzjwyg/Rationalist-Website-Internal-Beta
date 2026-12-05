// Receiver HUD: tuning dial, rolling clock, signal bars, waterfall, scrubber and the transcript log.
// Pure DOM/canvas, shared by the tunnel view and the static fallback.

import type { CommsBlock, CommsEpisode } from './data.ts';
import type { Envelope } from './peaks.ts';
import { activeBlock, BANDS, hash, speakerIndex } from './signal.ts';
import { decodeTick, tick } from './sfx.ts';

const $ = (id: string) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const GLYPHS = '░▒▓█▚▞▙▟0123456789ABCDEF<>#*+=信号接收频道噪声';
const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
export const clock = (t: number) => `${pad(t / 60)}:${pad(t % 60)}`;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.append(e);
  return e;
}

/** Scrambles el's data-text into place over `ms`; returns a function that finishes it instantly. */
export function decodeText(el: HTMLElement, ms: number, sound = false, at?: number): () => void {
  const text = el.dataset.text ?? el.textContent ?? '';
  let raf = 0;
  const t0 = performance.now();
  const paint = (u: number, seed: number) => {
    const n = Math.floor(text.length * u);
    let out = text.slice(0, n);
    for (let i = n; i < text.length; i++) {
      const ch = text[i];
      out += ch === ' ' ? ' ' : i < n + 6 ? GLYPHS[Math.floor(hash(i, seed) * GLYPHS.length)] : '';
    }
    el.textContent = out;
    return n;
  };
  if (at !== undefined) {
    paint(at, 3);
    return () => (el.textContent = text);
  }
  let last = -1;
  const step = () => {
    const u = Math.min(1, (performance.now() - t0) / ms);
    const n = paint(u, Math.floor(performance.now() / 50));
    if (sound && n !== last && n % 2 === 0) decodeTick(n);
    last = n;
    if (u < 1) raf = requestAnimationFrame(step);
  };
  step();
  return () => {
    cancelAnimationFrame(raf);
    el.textContent = text;
  };
}

export interface Hud {
  /** Per-frame update. */
  update(o: { t: number; dt: number; level: number; speaker: number; row: Uint8Array; playing: boolean; mode: string; sweep?: number; freq?: string }): void;
  /** Pre-fills the waterfall from a function of row age (screenshots). */
  fillFall(fn: (age: number, row: Uint8Array) => number): void;
  setDuration(d: number): void;
  /** Loudness envelope drawn behind the scrubber. */
  setEnvelope(env: Envelope): void;
  /** Rows received up to block k; k = index that is current. decodeAt freezes the current decode (shots). */
  log(k: number, animate: boolean, decodeAt?: number): void;
  centerOf(k: number): { x: number; y: number } | null;
}

export function createHud(ep: CommsEpisode, onSeek: (t: number) => void): Hud {
  const blocks = ep.blocks;
  let duration = ep.duration || (blocks.at(-1)?.start ?? 0) + 10;

  // ---- Dial ----------------------------------------------------------------------
  const scale = $('cm-dial-scale')!;
  const prog = $('cm-dial-prog')!;
  const freq = $('cm-dial-freq')!;
  function buildDial() {
    scale.textContent = '';
    const steps = Math.max(30, Math.ceil(duration));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * 360;
      const major = i % 10 === 0;
      const g = svg('g', { transform: `rotate(${a})` }, scale);
      svg('line', { x1: 0, y1: -196, x2: 0, y2: major ? -182 : -190, class: major ? 'major' : '' }, g);
      if (major) {
        const tx = svg('text', { x: 0, y: -206, 'text-anchor': 'middle' }, g);
        tx.textContent = clock(i * (duration / steps));
      }
    }
    blocks.forEach((b, i) => {
      const a = (b.start / duration) * 360;
      const g = svg('g', { transform: `rotate(${a})` }, scale);
      svg('path', { d: 'M0 -170v14M0 -152l3.5 -4l-3.5 -4l-3.5 4z', class: `d-mark ${b.speaker === 'B' ? 'is-b' : 'is-a'}` }, g);
      const tx = svg('text', { x: 0, y: -140, 'text-anchor': 'middle' }, g);
      tx.textContent = pad(i + 1);
    });
  }
  buildDial();
  let dialT = 0;
  $('cm-dur')!.textContent = '/ ' + clock(duration);

  // ---- Clock (rolling digits) ----------------------------------------------------------
  const timeEl = $('cm-time')!;
  const durEl = $('cm-dur')!;
  const digitCols: HTMLElement[] = [];
  'dd:dd.d'.split('').forEach((c, i) => {
    if (c !== 'd') {
      const s = document.createElement('span');
      s.className = 'sep';
      s.textContent = c;
      timeEl.append(s);
      return;
    }
    const d = document.createElement('span');
    d.className = 'd' + (i === 6 ? ' tenth' : '');
    const col = document.createElement('i');
    col.innerHTML = Array.from({ length: 10 }, (_, n) => `<b>${n}</b>`).join('');
    d.append(col);
    timeEl.append(d);
    digitCols.push(col);
  });
  let shownDigits = '';
  function setClock(t: number) {
    const s = clock(t).replace(':', '') + Math.floor((t * 10) % 10);
    if (s === shownDigits) return;
    shownDigits = s;
    [...s].forEach((ch, i) => (digitCols[i].style.transform = `translateY(${-Number(ch) * 1.2}em)`));
  }

  // ---- Meters ------------------------------------------------------------------------
  const bars = [...($('cm-bars')?.children ?? [])] as HTMLElement[];
  bars.forEach((b, i) => (b.style.height = `${25 + (i / (bars.length - 1)) * 75}%`));
  const sig = $('cm-sig')!;
  const spk = $('cm-spk')!;
  const pk = $('cm-pk')!;
  const mode = $('cm-mode')!;
  let lvl = 0;

  // ---- Waterfall -----------------------------------------------------------------------
  const fall = $('cm-fall') as HTMLCanvasElement;
  const FALL_H = 220;
  fall.width = BANDS;
  fall.height = FALL_H;
  const fctx = fall.getContext('2d')!;
  fctx.fillStyle = '#000';
  fctx.fillRect(0, 0, BANDS, FALL_H);
  const line = fctx.createImageData(BANDS, 1);
  const palette = [
    [255, 176, 32],
    [47, 220, 255],
  ];
  function fallRow(row: Uint8Array, speaker: number, y = 0) {
    const [r, g, b] = palette[speaker];
    for (let i = 0; i < BANDS; i++) {
      const v = row[i] / 255;
      const hot = Math.max(0, v - 0.6) * 2.5;
      line.data[i * 4] = Math.min(255, r * v * 1.3 + 255 * hot);
      line.data[i * 4 + 1] = Math.min(255, g * v * 1.3 + 255 * hot);
      line.data[i * 4 + 2] = Math.min(255, b * v * 1.3 + 40 * v + 255 * hot);
      line.data[i * 4 + 3] = 255;
    }
    fctx.putImageData(line, 0, y);
  }
  const FALL_RATE = 30;
  let fallAcc = 0;

  // ---- Scrubber ------------------------------------------------------------------------
  const scrub = $('cm-scrub')!;
  const fill = $('cm-scrub-fill')!;
  const head = $('cm-head')!;
  function placeMarkers() {
    scrub.querySelectorAll<HTMLElement>('.cm-marker').forEach((m) => (m.style.left = `${(Number(m.dataset.seek) / duration) * 100}%`));
    scrub.setAttribute('aria-valuemax', String(Math.round(duration)));
  }
  placeMarkers();

  // Waveform behind the scrubber: one bar per 3 px, speaker-coloured, brighter once played.
  const wave = $('cm-scrub-wave') as HTMLCanvasElement | null;
  const wctx = wave?.getContext('2d');
  let env: Envelope | null = null;
  let waveV: Float32Array | null = null;
  let waveS: Uint8Array | null = null;
  let wavePlayed = -1;
  function measureWave() {
    if (!wave || !env) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    wave.width = Math.round(wave.clientWidth * dpr);
    wave.height = Math.round(wave.clientHeight * dpr);
    const n = Math.floor(wave.clientWidth / 3);
    waveV = new Float32Array(n);
    waveS = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * duration;
      waveV[i] = env(t0, t0 + duration / n);
      waveS[i] = speakerIndex(blocks, activeBlock(blocks, t0 + duration / n / 2));
    }
    wavePlayed = -1;
  }
  function drawWave(p: number) {
    if (!wctx || !waveV || !waveS || !wave) return;
    const n = waveV.length;
    const played = Math.round(p * n);
    if (played === wavePlayed) return;
    wavePlayed = played;
    const { width: w, height: hh } = wave;
    const bw = w / n;
    wctx.clearRect(0, 0, w, hh);
    for (let i = 0; i < n; i++) {
      wctx.fillStyle = waveS[i] ? (i < played ? '#2fdcff' : '#2fdcff47') : i < played ? '#ffb020' : '#ffb02047';
      const bh = Math.max(1, waveV[i] * hh);
      wctx.fillRect(i * bw, (hh - bh) / 2, Math.max(1, bw * 0.6), bh);
    }
  }
  addEventListener('resize', () => (measureWave(), drawWave(curT / duration)));

  const timeAt = (x: number) => {
    const r = scrub.getBoundingClientRect();
    return Math.max(0, Math.min(1, (x - r.left) / r.width)) * duration;
  };
  scrub.addEventListener('pointerdown', (e) => {
    const m = (e.target as HTMLElement).closest<HTMLElement>('.cm-marker');
    if (m) return; // markers handle their own click
    scrub.setPointerCapture(e.pointerId);
    const t = timeAt(e.clientX);
    head.style.left = `${(t / duration) * 100}%`;
    const up = (ev: PointerEvent) => {
      scrub.removeEventListener('pointerup', up);
      scrub.removeEventListener('pointermove', move);
      onSeek(timeAt(ev.clientX));
    };
    const move = (ev: PointerEvent) => (head.style.left = `${(timeAt(ev.clientX) / duration) * 100}%`);
    scrub.addEventListener('pointerup', up);
    scrub.addEventListener('pointermove', move);
  });
  scrub.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onSeek(Math.max(0, Math.min(duration, curT + (e.key === 'ArrowRight' ? 5 : -5))));
    }
  });
  document.querySelectorAll<HTMLElement>('[data-seek]').forEach((el) =>
    el.addEventListener('click', () => {
      tick(1.3);
      onSeek(Number(el.dataset.seek));
    }),
  );

  // ---- Transcript log ------------------------------------------------------------------
  const rows = [...document.querySelectorAll<HTMLElement>('.cm-row')];
  const logEl = $('cm-log')!;
  let current = -2;
  const finishers = new Map<number, () => void>();
  function log(k: number, animate: boolean, decodeAt?: number) {
    if (k === current && decodeAt === undefined) return;
    current = k;
    rows.forEach((r, i) => {
      const zh = r.querySelector<HTMLElement>('.cm-zh')!;
      r.classList.toggle('is-pending', i > k);
      r.classList.toggle('is-current', i === k);
      if (i > k || i < k) {
        finishers.get(i)?.();
        finishers.delete(i);
        r.classList.remove('is-decoding');
      }
      if (i === k) {
        finishers.get(i)?.();
        if (decodeAt !== undefined || animate) {
          r.classList.add('is-decoding');
          const fin = decodeText(zh, 1100, animate, decodeAt);
          finishers.set(i, fin);
          if (decodeAt === undefined)
            setTimeout(() => {
              if (finishers.get(i) === fin) r.classList.remove('is-decoding');
            }, 1150);
        } else zh.textContent = zh.dataset.text ?? '';
      }
    });
    const target = rows[Math.max(0, k)];
    if (target) {
      const top = target.offsetTop - logEl.clientHeight * 0.28;
      if (decodeAt !== undefined || !animate) logEl.style.scrollBehavior = 'auto';
      logEl.scrollTop = Math.max(0, top);
      logEl.style.scrollBehavior = '';
    }
    pk.textContent = `${Math.max(0, k + 1)}/${blocks.length}`;
  }

  let curT = 0;
  let shownK = -1;
  return {
    update({ t, dt, level, speaker, row, playing, mode: m, sweep, freq: freqText }) {
      curT = t;
      const k = shownK;
      setClock(t);
      const p = Math.min(1, t / duration);
      fill.style.transform = `scaleX(${p})`;
      head.style.left = `${p * 100}%`;
      scrub.setAttribute('aria-valuenow', String(Math.round(t)));
      prog.setAttribute('stroke-dasharray', `${(p * 1000).toFixed(1)} 1000`);
      dialT = dt > 0 ? dialT + (t - dialT) * Math.min(1, dt * 5) : t;
      // Acquiring: the scale spins in from a turn and a half and settles on the episode's start.
      const spin = sweep === undefined ? 0 : 540 * Math.pow(1 - Math.min(1, sweep / 0.55), 3);
      scale.setAttribute('transform', `rotate(${(spin - (dialT / duration) * 360).toFixed(2)})`);
      freq.textContent = freqText ?? (k >= 0 ? `CH ${pad(k + 1)} · SPK ${blocks[k].speaker || '-'}` : 'CARRIER · 待接收');
      drawWave(p);
      lvl = dt > 0 ? lvl + (level - lvl) * Math.min(1, dt * 12) : level;
      const on = Math.round(lvl * bars.length);
      bars.forEach((b, i) => b.classList.toggle('on', i < on));
      sig.textContent = lvl > 0.01 ? `${(20 * Math.log10(lvl)).toFixed(1)} dB` : '-∞ dB';
      spk.textContent = playing || m === 'SIM' ? (speaker ? 'B · CYAN' : 'A · AMBER') : '--';
      mode.textContent = m;
      fallAcc += dt * FALL_RATE;
      if (fallAcc >= 1) {
        const n = Math.min(FALL_H, Math.floor(fallAcc));
        fallAcc -= n;
        fctx.drawImage(fall, 0, 0, BANDS, FALL_H - n, 0, n, BANDS, FALL_H - n);
        for (let i = 0; i < n; i++) fallRow(row, speaker, i);
      }
    },
    fillFall(fn) {
      const row = new Uint8Array(BANDS);
      for (let y = 0; y < FALL_H; y++) {
        const s = fn(y / FALL_RATE, row);
        fallRow(row, s, y);
      }
    },
    setDuration(d) {
      if (!d || Math.abs(d - duration) < 0.5) return;
      duration = d;
      durEl.textContent = '/ ' + clock(d);
      buildDial();
      placeMarkers();
      measureWave();
    },
    setEnvelope(e) {
      env = e;
      measureWave();
      drawWave(curT / duration);
    },
    log(k, animate, decodeAt) {
      shownK = k;
      log(k, animate, decodeAt);
    },
    centerOf(k) {
      const r = rows[k]?.getBoundingClientRect();
      return r ? { x: r.left + 26, y: r.top + r.height / 2 } : null;
    },
  };
}

export type { CommsBlock };
