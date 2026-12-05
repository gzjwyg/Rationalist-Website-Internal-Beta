// /lab/routes/ entry: departure hall, decoding board, the 3D network or SVG map, ride mode with
// platforms and transfers, the opening, HUD, sound and the ?shot= freeze states.

import { Vector3 } from 'three';
import type { Tier } from '../types.ts';
import { hasWebGL2, pickTier, savedTier, TIERS } from '../tier.ts';
import { load, save } from '../store.ts';
import { startArrival } from '../warp-arrive.ts';
import { coach, mountHelp, targetChip } from '../ui/coach.ts';
import type { RoutesData } from './data.ts';
import { HUB, layoutNetwork } from './layout.ts';
import { labelPrio, placeLabels, type LabelIn, type LabelOut } from './labels.ts';
import { visitedSet } from './progress.ts';
import { createBoard, idleBoard, lineBoard, lineNo } from './board.ts';
import { renderStatic } from './static2d.ts';
import { chime, flap, isMuted, setHum, setMuted, sweep, tick, unlock } from './sfx.ts';
import type { Pose, RoutesScene } from './scene.ts';
import { pacer } from '../pace.ts';

const $ = (id: string) => document.getElementById(id)!;
const body = document.body;
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const frozen = !!shot;
if (frozen) document.body.classList.add('is-shot');
const data: RoutesData = JSON.parse($('rt-data').textContent!);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const staticMode = params.has('static') || shot === 'static' || (!frozen && reduced) || !hasWebGL2();
const forcedTier = TIERS.includes(params.get('tier') as Tier) ? (params.get('tier') as Tier) : null;
let tier: Tier = forcedTier ?? (frozen ? 'medium' : pickTier());
const showStats = params.get('stats') === '1';
const arrival = startArrival({ label: '航线 · ROUTES', reduced, colors: ['#eefbff', '#8fe9ff', '#36e2ff', '#ff5c9d'] });

const phone = () => innerWidth < 760;
const OPEN_FIRST = 3, OPEN_RETURN = 1.2;
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const pad = (n: number) => String(n).padStart(2, '0');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// Phones, and any view whose free area between the panels is taller than wide, get the network
// turned upright. Recomputed on rotation or a large resize.
const wantPortrait = () => {
  if (phone()) return true;
  const side = staticMode ? Math.min(390, innerWidth * 0.28) + Math.min(480, innerWidth * 0.34) : Math.min(380, innerWidth * 0.27) + Math.min(470, innerWidth * 0.33);
  return innerWidth - side < innerHeight - 140;
};
let portrait = wantPortrait();
let layout = layoutNetwork(data, { portrait });
const stationById = new Map(data.stations.map((s) => [s.id, s]));
const interchanges = new Map<string, number[]>();
layout.nodes.forEach((n, id) => id !== HUB && interchanges.set(id, n.lines));
let visited = visitedSet(data.stations);

// ---- Board, gates, HUD ---------------------------------------------------------------
const pool = data.lines.map((l) => l.title + l.motivation + l.summary).join('') + data.stations.map((s) => s.title).join('');
const board = createBoard($('rt-board-in'), pool, flap);
const gates = [...document.querySelectorAll<HTMLButtonElement>('.rt-gate')];
let selected: number | null = null; // pinned by click
let hover: number | null = null; // preview by hover / focus
let shown: number | null | undefined; // what the board currently shows
let mode: 'boot' | 'opening' | 'map' | 'ride' = 'boot';

function showBoard(li: number | null, instant = false) {
  if (li === shown) return;
  shown = li;
  body.classList.add('board-on');
  board.set(li === null ? idleBoard(data, visited) : lineBoard(data, li, visited, interchanges), instant || frozen);
  body.dataset.line = li === null ? '' : String(li);
}
const focused = () => hover ?? selected;

function refreshHud() {
  $('rt-visited').textContent = `${visited.size} / ${data.stations.length}`;
}

function clockText(d = new Date()) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

gates.forEach((g) => {
  const li = Number(g.dataset.li);
  g.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse' || mode !== 'map') return;
    hover = li;
    tick(1 + li * 0.08);
  });
  g.addEventListener('pointerleave', () => (hover = null));
  g.addEventListener('focus', () => mode === 'map' && !g.matches(':hover') && (hover = li));
  g.addEventListener('blur', () => (hover = null));
  g.addEventListener('click', () => {
    unlock();
    if (mode !== 'map') return;
    selected = selected === li && !phone() ? null : li;
    hover = null;
    body.classList.toggle('sheet-open', selected !== null);
    tick(1.3);
  });
});
$('rt-sheet-x').addEventListener('click', () => {
  selected = null;
  body.classList.remove('sheet-open');
});
$('rt-board').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('[data-act="board"]');
  if (b && shown !== null && shown !== undefined) {
    unlock();
    startRide(shown, 0);
  }
});

const soundBtn = $('rt-sound');
const paintSound = () => {
  const on = !isMuted() && soundStarted;
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.querySelector('b')!.textContent = on ? '开' : '关';
};
let soundStarted = false;
soundBtn.addEventListener('click', () => {
  unlock();
  if (!soundStarted) {
    soundStarted = true;
    setMuted(false);
  } else setMuted(!isMuted());
  paintSound();
  if (!isMuted()) chime();
});
addEventListener('pointerdown', () => {
  unlock();
  if (!soundStarted) {
    soundStarted = true;
    paintSound();
  }
}, { once: true });
paintSound();

// ---- Ride state ------------------------------------------------------------------------
interface Ride {
  li: number;
  k: number; // target stop index
  s: number; // current arc length
  from: number;
  to: number;
  u: number; // glide progress 0..1
  dur: number;
  enter: number; // map → track blend 0..1
  leaving: boolean;
  xfer: { from: number; fromS: number; u: number } | null;
}
let ride: Ride | null = null;
const platform = $('rt-platform');
const transferEl = $('rt-transfer');

function startRide(li: number, k: number, instant = false) {
  mode = 'ride';
  body.dataset.mode = 'ride';
  body.classList.remove('sheet-open');
  const to = layout.lines[li].stopS[k + 1];
  ride = { li, k, s: instant ? to : 0, from: 0, to, u: instant ? 1 : 0, dur: instant ? 0 : 1.3 + to * 0.12, enter: instant ? 1 : 0, leaving: false, xfer: null };
  platform.hidden = true;
  if (!instant) sweep();
}

function goStop(k: number) {
  if (!ride) return;
  const l = layout.lines[ride.li];
  ride.k = k;
  ride.from = ride.s;
  ride.to = l.stopS[k + 1];
  ride.u = 0;
  ride.dur = 1 + Math.abs(ride.to - ride.from) * 0.14;
  platform.hidden = true;
  platform.classList.remove('is-in');
}

function transfer(to: number, instantU?: number) {
  if (!ride) return;
  const id = data.lines[ride.li].stops[ride.k].id;
  const k = data.lines[to].stops.findIndex((s) => s.id === id);
  if (k < 0) return;
  const fromS = ride.s;
  const from = ride.li;
  ride.li = to;
  ride.k = k;
  ride.s = ride.from = ride.to = layout.lines[to].stopS[k + 1];
  ride.u = 1;
  ride.xfer = { from, fromS, u: instantU ?? 0 };
  platform.hidden = true;
  platform.classList.remove('is-in');
  transferEl.hidden = false;
  transferEl.style.setProperty('--c', data.lines[to].color);
  transferEl.innerHTML = `<span>换乘 · TRANSFER</span><b><i style="background:${data.lines[from].color}"></i>${lineNo(data.lines[from])} → <i style="background:${data.lines[to].color}"></i>${lineNo(data.lines[to])}</b><em>${esc(data.lines[to].title)} · ${esc(data.lines[to].motivation)}</em>`;
  showBoard(to, true);
  sweep();
}

function leaveRide() {
  if (!ride) return;
  $('rt-next').hidden = true;
  ride.leaving = true;
  platform.hidden = true;
  platform.classList.remove('is-in');
  setHum(0);
}

function showPlatform() {
  if (!ride) return;
  const l = data.lines[ride.li];
  const stop = l.stops[ride.k];
  const st = stationById.get(stop.id)!;
  const last = ride.k === l.stops.length - 1;
  const xs = (interchanges.get(stop.id) ?? []).filter((x) => x !== ride!.li);
  const done = visited.has(stop.id);
  platform.style.setProperty('--c', l.color);
  platform.innerHTML = `
    <div class="pf-frame"><i class="pf-post l"></i><i class="pf-post r"></i><i class="pf-lintel"></i></div>
    <p class="pf-meta"><span class="pf-no">${lineNo(l)}</span>${esc(l.title)} · STOP ${pad(ride.k + 1)} / ${pad(l.stops.length)}${last ? ' · 终点站 TERMINUS' : ''}</p>
    <h2 class="pf-title">${esc(st.title)}</h2>
    <p class="pf-kind">${st.outside ? '⇗ 换乘站外线路 · ' : ''}${esc(st.kind)}${done ? ' · <b>✓ 已读</b>' : ''}</p>
    ${stop.note ? `<p class="pf-note">${esc(stop.note)}</p>` : ''}
    ${xs.length ? `<div class="pf-xfer"><span>可换乘 TRANSFER</span>${xs.map((x) => `<button type="button" data-xfer="${x}" title="换乘到 ${esc(data.lines[x].title)}" style="--x:${data.lines[x].color}"><i>${lineNo(data.lines[x])}</i>${esc(data.lines[x].title)}</button>`).join('')}</div>` : ''}
    <div class="pf-acts">
      <a class="pf-open ui-btn is-primary" href="${esc(st.url)}"${st.external ? ' target="_blank" rel="noopener"' : ''}>打开这一站 →</a>
      ${last ? '<button type="button" class="ui-btn" data-act="hall">返回大厅</button>' : '<button type="button" class="ui-btn" data-act="next">下一站 ›</button>'}
      <button type="button" class="pf-x ui-btn" data-act="hall" aria-label="返回大厅" title="返回大厅">×</button>
    </div>`;
  platform.hidden = false;
  requestAnimationFrame(() => platform.classList.add('is-in'));
}

platform.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const x = t.closest<HTMLElement>('[data-xfer]');
  if (x) return transfer(Number(x.dataset.xfer));
  const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
  if (act === 'next' && ride) goStop(ride.k + 1);
  if (act === 'hall') leaveRide();
});

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (mode === 'ride') leaveRide();
    else if (mode === 'opening') skipOpening();
    else {
      selected = null;
      body.classList.remove('sheet-open');
    }
  }
  if (mode === 'ride' && ride && !platform.hidden && (e.key === 'ArrowRight' || e.key === ' ') && ride.k < data.lines[ride.li].stops.length - 1) {
    e.preventDefault();
    goStop(ride.k + 1);
  }
});

// ---- Opening -------------------------------------------------------------------------
let openU = 1;
let openDur = load('routes-seen') === '1' ? OPEN_RETURN : OPEN_FIRST;
const skipBtn = $('rt-skip');
function skipOpening() {
  openU = 1;
}
skipBtn.addEventListener('click', skipOpening);

// ---- How to use: gesture row and first-visit guide -------------------------------------
const touch = matchMedia('(pointer: coarse)').matches;
$('rt-hint').innerHTML = touch
  ? '<span class="h-map">点按 出发理由 查看路线</span><span class="h-map">点按 车站 打开文章</span><span class="h-ride">点按 下一站 继续</span><span class="h-ride">点按 × 返回大厅</span>'
  : '<span class="h-map">点击 出发理由 查看路线</span><span class="h-map">点击 车站 打开文章</span><span class="h-ride"><kbd>→</kbd> 下一站</span><span><kbd>Esc</kbd> 返回</span>';
const stationTarget = () => {
  for (const a of document.querySelectorAll<HTMLElement>('.rt-lbl:not(.is-hub) .hit')) {
    const r = a.getBoundingClientRect();
    if (r.width && r.left > innerWidth * 0.3 && r.right < innerWidth * 0.62 && r.top > 80 && r.bottom < innerHeight - 140)
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: Math.max(r.width, r.height) / 2 + 6 };
  }
  return null;
};
const guide = coach('routes', [
  { target: '#rt-ask', title: '航线', body: '这是阅读指南的实验入口。每条线路是一组按顺序读的文章，车站就是一篇篇文章或章节。' },
  { target: '#rt-gates', title: '选一个出发理由', body: '点一个最像你的理由，地图会亮出这条线路，右侧的发车牌列出每一站。' },
  { target: stationTarget, title: '车站', body: '地图上的车站可以直接点开；鼠标停在上面会显示站名。读过的站会亮起 ✓。' },
  { target: '#rt-board', title: '乘坐', body: '选好线路后点发车牌上的「乘坐」，沿线一站站前进，每站都能打开文章。想看普通版，点左上角「阅读指南 →」。' },
], { chrome: ['.rt-top', '.rt-hall', '.rt-board', '.rt-hud', '.rt-tools', '.rt-hint'], toggleIn: '.rt-tools' });
mountHelp(() => guide.start());

// ---- Static fallback -----------------------------------------------------------------
function runStatic() {
  body.classList.add('is-static');
  const host = $('rt-static');
  host.hidden = false;
  let map = renderStatic(host, data, layout, visited);
  addEventListener('resize', () => {
    if (wantPortrait() === portrait) return;
    portrait = !portrait;
    layout = layoutNetwork(data, { portrait });
    map = renderStatic(host, data, layout, visited);
    map.focus(focused());
  });
  mode = 'map';
  body.dataset.mode = 'map';
  const line = params.get('g');
  const pick = line ? data.lines.findIndex((l) => l.slug === line) : -1;
  if (pick >= 0) selected = pick;
  let last: number | null | undefined;
  const sync = () => {
    const f = focused();
    if (f !== last) {
      last = f;
      map.focus(f);
      showBoard(f, true);
    }
  };
  // The board's BOARD button makes no sense without the ride: it opens the guide page instead.
  $('rt-board').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-act="board"]');
    if (b && shown != null) location.href = data.lines[shown].url;
  }, true);
  setInterval(() => {
    sync();
    if (!frozen) $('rt-clock').textContent = clockText();
  }, 120);
  sync();
  refreshHud();
  $('rt-clock').textContent = frozen ? '08:42:10' : clockText();
  body.dataset.ready = '1';
  if (arrival) void arrival.play().then(() => guide.maybeStart());
  else guide.maybeStart();
}

// ---- 3D --------------------------------------------------------------------------------
async function run3D() {
  const { createScene } = await import('./scene.ts');
  let scene: RoutesScene;
  try {
    scene = createScene(data, layout, tier);
  } catch {
    return runStatic();
  }
  $('rt-world').prepend(scene.canvas);
  scene.setVisited(visited);
  const next = $('rt-next');

  const insets = () =>
    phone()
      ? mode === 'ride'
        ? { left: 0, right: 0, top: 60, bottom: Math.round(innerHeight * 0.4) }
        : { left: 0, right: 0, top: 215, bottom: body.classList.contains('sheet-open') ? Math.round(innerHeight * 0.5) : 150 }
      : mode === 'ride'
        ? { left: 0, right: 0, top: 60, bottom: Math.round(innerHeight * 0.08 + 300) }
        : { left: Math.min(380, innerWidth * 0.27), right: Math.min(470, innerWidth * 0.33), top: 70, bottom: 70 };
  let insetKey = '';
  const resize = () => {
    const ins = insets();
    insetKey = JSON.stringify(ins) + innerWidth + 'x' + innerHeight;
    scene.resize(innerWidth, innerHeight, ins);
  };
  resize();

  // Labels: one per station, with a hit target on the station itself (hover / focus reveals a
  // label hidden by the placer; click opens the station).
  const labelHost = $('rt-labels');
  interface Lbl { el: HTMLElement; inner: HTMLElement; ld: HTMLElement; id: string; lines: number[]; w: number; h: number; wc: number; hc: number }
  let labels: Lbl[] = [];
  let placed = new Map<string, LabelOut>();
  const buildLabels = () => {
    labelHost.innerHTML = '';
    placed = new Map();
    labels = [...layout.nodes.values()].map((nd) => {
      const el = document.createElement('div');
      const st = stationById.get(nd.id);
      el.className = 'rt-lbl al-l' + (nd.id === HUB ? ' is-hub' : '') + (st?.outside ? ' is-out' : '') + (nd.lines.length > 1 && nd.id !== HUB ? ' is-x' : '');
      const text =
        nd.id === HUB
          ? '<b>中央枢纽</b><small>CENTRAL HUB · 出发大厅</small>'
          : `<b>${esc(st!.title)}</b><small>${st!.outside ? '⇗ 站外 · ' : ''}${esc(st!.kind)}<span class="ok"> · ✓</span></small>`;
      const hit = st ? `<a class="hit" data-chip="打开《${esc(st.title)}》" href="${esc(st.url)}"${st.external ? ' target="_blank" rel="noopener"' : ''} aria-label="${esc(st.title)}（${esc(st.kind)}）"></a>` : '';
      el.innerHTML = `<i class="ld"></i>${hit}<div class="in">${text}</div>`;
      labelHost.append(el);
      return { el, inner: el.querySelector<HTMLElement>('.in')!, ld: el.querySelector<HTMLElement>('.ld')!, id: nd.id, lines: nd.lines, w: 0, h: 0, wc: 0, hc: 0 };
    });
    paintVisited();
    measureLabels();
  };
  const measureLabels = () => {
    for (const l of labels) {
      const b = l.inner.querySelector('b')!;
      l.w = l.inner.offsetWidth;
      l.h = l.inner.offsetHeight;
      l.wc = b.offsetWidth;
      l.hc = b.offsetHeight;
    }
  };
  const paintVisited = () => labels.forEach((l) => l.el.classList.toggle('is-done', visited.has(l.id)));
  paintVisited();
  const refreshVisited = () => {
    visited = visitedSet(data.stations);
    scene.setVisited(visited);
    paintVisited();
    refreshHud();
  };
  addEventListener('storage', refreshVisited);

  buildLabels();
  // Fonts can change label sizes after first paint.
  void document.fonts?.ready.then(measureLabels);

  // Rotation or a large resize can flip the layout between upright and landscape: rebuild the
  // scene and labels in place, keeping the mode, the focused line and the ride position.
  let rebuildT = 0;
  const rebuild = () => {
    portrait = wantPortrait();
    layout = layoutNetwork(data, { portrait });
    scene.dispose();
    scene = createScene(data, layout, tier);
    $('rt-world').prepend(scene.canvas);
    scene.setVisited(visited);
    scene.setOpening(mode === 'opening' ? ease(openU) : 1);
    buildLabels();
    resize();
    if (ride) {
      ride.s = ride.from = ride.to = layout.lines[ride.li].stopS[ride.k + 1];
      ride.u = 1;
      if (ride.xfer) {
        ride.xfer = null;
        transferEl.hidden = true;
        showPlatform();
      }
    }
    snapPose = true;
  };
  addEventListener('resize', () => {
    resize();
    clearTimeout(rebuildT);
    if (wantPortrait() !== portrait) rebuildT = window.setTimeout(rebuild, frozen ? 0 : 180);
  });
  let snapPose = false;

  const lift = data.lines.map(() => 0);
  const dim = data.lines.map(() => 1);
  const wp = new Vector3();
  let wall = 0;
  let pose: Pose = scene.mapPose(0);

  // Platform gate: appears at the station on arrival, with a light sweep across it.
  let gateU = -1;
  function updateGate(dt: number) {
    const arrived = !!ride && !ride.leaving && ride.enter >= 1 && ride.u >= 1 && !ride.xfer && !platform.hidden;
    if (!arrived) gateU = -1;
    else if (gateU < 0) gateU = frozen ? 0.62 : 0;
    else if (!frozen) gateU = Math.min(1, gateU + dt / 1.1);
    scene.setGate(arrived && ride ? ride.li : null, ride?.k ?? 0, Math.max(0, gateU));
  }

  function updateFocus(dt: number, snap = false) {
    const f = mode === 'ride' && ride ? ride.li : mode === 'map' ? focused() : null;
    const xf = ride?.xfer;
    data.lines.forEach((_, i) => {
      const tl = mode === 'map' && f === i ? 0.75 : 0;
      const td = f === null || f === i || (xf && xf.u < 1 && xf.from === i) ? 1 : mode === 'ride' ? 0.22 : 0.16;
      const k = snap ? 1 : 1 - Math.exp(-dt * 7);
      lift[i] += (tl - lift[i]) * k;
      dim[i] += (td - dim[i]) * k;
    });
    scene.setFocus(lift, dim);
  }

  function step(dt: number) {
    wall += dt;
    // Opening
    if (mode === 'opening') {
      openU = Math.min(1, openU + dt / openDur);
      scene.setOpening(ease(openU));
      if (openU > 0.78 && shown === undefined) showBoard(null);
      if (openU >= 1) endOpening();
    }
    if (mode === 'map') {
      const f = focused();
      if (f !== shown) showBoard(f);
    }
    updateFocus(dt);
    scene.advance(dt);
    board.update(dt);

    // Camera
    let target: Pose;
    if (mode === 'opening') {
      const a = scene.openingPose(wall), b = scene.mapPose(wall);
      target = lerpPose(a, b, ease(openU));
    } else if (mode === 'ride' && ride) {
      const r = ride;
      if (r.leaving) {
        r.enter = Math.max(0, r.enter - dt / 1.2);
        if (r.enter <= 0) {
          ride = null;
          mode = 'map';
          body.dataset.mode = 'map';
          transferEl.hidden = true;
          showBoard(selected);
        }
      } else if (r.enter < 1) {
        r.enter = Math.min(1, r.enter + dt / 1.4);
      } else if (r.xfer && r.xfer.u < 1) {
        r.xfer.u = Math.min(1, r.xfer.u + dt / 1.6);
        if (r.xfer.u >= 1) {
          transferEl.hidden = true;
          r.xfer = null;
          chime();
          showPlatform();
        }
      } else if (r.u < 1) {
        r.u = Math.min(1, r.u + dt / r.dur);
        if (r.dur > 0) showNext(r);
        r.s = r.from + (r.to - r.from) * ease(r.u);
        setHum(Math.sin(Math.PI * r.u));
        if (r.u >= 1) {
          next.hidden = true;
          setHum(0.08);
          chime();
          showPlatform();
        }
      }
      const rp = scene.ridePose(r.li, r.s);
      if (r.xfer && r.xfer.u < 1) {
        const a = scene.ridePose(r.xfer.from, r.xfer.fromS);
        const u = ease(r.xfer.u);
        target = lerpPose(a, rp, u);
        const lifted = Math.sin(Math.PI * r.xfer.u) * 1.6;
        target.pos.y += lifted;
        target.look.y += lifted * 0.4;
      } else target = rp;
      if (r.enter < 1) {
        const e = ease(r.enter);
        const m = scene.mapPose(wall);
        const out = lerpPose(m, target, e);
        out.pos.y += Math.sin(Math.PI * e) * 0.8;
        target = out;
      }
    } else {
      // Phones with the board sheet open frame the chosen line alone, eased.
      const f = phone() && body.classList.contains('sheet-open') ? selected : null;
      target = lerpPose(pose, scene.mapPose(wall, f), dt && !snapPose ? 1 - Math.exp(-dt * 3) : 1);
    }
    snapPose = false;
    pose = target;
    updateGate(dt);

    // Insets change with the phone sheet
    const k = JSON.stringify(insets()) + innerWidth + 'x' + innerHeight;
    if (k !== insetKey) resize();

    scene.render(wall, pose);

    placeAll();
  }

  // Station labels, re-placed every frame against the projected tracks, glyphs and each other.
  function placeAll() {
    const riding = mode === 'ride';
    const ph = phone();
    const items: LabelIn[] = [];
    const dots: { x: number; y: number; r: number }[] = [];
    const proj = new Map<string, { x: number; y: number; show: number }>();
    for (const l of labels) {
      scene.stationWorld(l.id, wp);
      const p = scene.project(wp);
      const lit = scene.stationLit(l.id);
      const dimmed = l.id !== HUB && l.lines.every((li) => dim[li] < 0.5);
      const show = riding || p.z > 1 || lit <= 0 || !l.w ? 0 : lit * (dimmed ? (ph ? 0 : 0.28) : 1);
      proj.set(l.id, { x: p.x, y: p.y, show });
      if (p.z > 1) continue;
      dots.push({ x: p.x, y: p.y, r: (l.id === HUB ? 22 : l.lines.length > 1 ? 18 : 10) * (ph ? 0.8 : 1) });
      const r = (l.id === HUB ? 24 : stationById.get(l.id)?.outside ? 15 : l.lines.length > 1 ? 21 : 10) * (ph ? 0.8 : 1);
      if (show > 0) items.push({ id: l.id, x: p.x, y: p.y, w: l.w, h: l.h, wc: l.wc, hc: l.hc, prio: labelPrio(l.id === HUB, l.lines.length, dimmed), r });
    }
    if (!riding) {
      const samples: { x: number; y: number }[] = [];
      layout.lines.forEach((ln, li) => {
        if (dim[li] < 0.3) return;
        for (let s = 0; s <= ln.len; s += 0.25) {
          const p = scene.project(scene.trackWorld(li, s, wp));
          samples.push({ x: p.x, y: p.y });
        }
      });
      const ins = insets();
      const bounds = ph
        ? { x0: 6, y0: ins.top - 10, x1: innerWidth - 6, y1: innerHeight - ins.bottom }
        : { x0: ins.left - 10, y0: ins.top - 10, x1: innerWidth - ins.right + 10, y1: innerHeight - ins.bottom + 20 };
      placed = placeLabels(items, { dots, samples, bounds, near: ph ? 4 : 6, far: ph ? 28 : 36, trackCost: ph ? 1 : 0.8, prev: placed });
    }
    for (const l of labels) {
      const p = proj.get(l.id)!;
      const o = placed.get(l.id);
      l.el.style.opacity = o && p.show > 0 ? String(p.show) : '0';
      l.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      if (!o) continue;
      l.el.classList.toggle('is-compact', o.mode === 'compact');
      l.el.classList.toggle('is-hid', o.mode === 'hidden');
      l.el.classList.toggle('has-ld', !!o.leader);
      for (const a of ['l', 'c', 'r'] as const) l.el.classList.toggle(`al-${a}`, o.align === a);
      l.inner.style.width = `${Math.ceil(o.w) + 1}px`;
      l.inner.style.transform = `translate(${o.dx.toFixed(1)}px, ${o.dy.toFixed(1)}px)`;
      if (o.leader) {
        const [lx, ly] = o.leader;
        l.ld.style.width = `${Math.hypot(lx, ly).toFixed(1)}px`;
        l.ld.style.transform = `rotate(${Math.atan2(ly, lx)}rad)`;
      }
    }
  }

  function showNext(r: Ride) {
    const l = data.lines[r.li];
    const st = stationById.get(l.stops[r.k].id)!;
    if (next.hidden || next.dataset.k !== `${r.li}:${r.k}`) {
      next.dataset.k = `${r.li}:${r.k}`;
      next.style.setProperty('--c', l.color);
      next.innerHTML = `<span>下一站 · NEXT</span><b>${esc(st.title)}</b><i></i>`;
      next.hidden = false;
    }
    next.style.setProperty('--u', r.u.toFixed(3));
  }

  function endOpening() {
    mode = 'map';
    body.dataset.mode = 'map';
    skipBtn.hidden = true;
    scene.setOpening(1);
    if (shown === undefined) showBoard(null);
    save('routes-seen', '1');
    if (!arrival) guide.maybeStart();
  }

  // Stations are the clickable things in the scene: name them on hover.
  const chip = targetChip();
  labelHost.addEventListener('pointerover', (e) => {
    const hit = (e.target as HTMLElement).closest<HTMLElement>('.hit');
    if (!hit || e.pointerType !== 'mouse') return;
    const r = hit.getBoundingClientRect();
    chip.show(hit.dataset.chip!, r.right, r.top + r.height / 2);
  });
  labelHost.addEventListener('pointerout', (e) => {
    if ((e.target as HTMLElement).closest('.hit')) chip.hide();
  });

  // ---- Screenshot states ---------------------------------------------------------------
  if (frozen && shot !== 'arrive') {
    const g = data.lines.findIndex((l) => l.slug === params.get('g'));
    const li = g >= 0 ? g : 0;
    const k = Math.max(0, Math.min(data.lines[li].stops.length - 1, Number(params.get('s') ?? 0)));
    for (let i = 0; i < 480; i++) scene.advance(1 / 60);
    wall = 6;
    if (shot === 'opening') {
      mode = 'opening';
      body.dataset.mode = 'opening';
      openU = clamp01(Number(params.get('u') ?? 0.5));
      openDur = 1e9;
      skipBtn.hidden = false;
      if (openU > 0.78) showBoard(null, true);
    } else {
      openU = 1;
      endOpening();
      if (shot === 'line' || shot === 'mobile-line') {
        selected = li;
        body.classList.toggle('sheet-open', true);
        showBoard(li, true);
      } else if (shot === 'glide') {
        showBoard(li, true);
        startRide(li, Math.max(0, k - 1), true);
        goStop(k);
        ride!.u = clamp01(Number(params.get('u') ?? 0.5));
        ride!.s = ride!.from + (ride!.to - ride!.from) * ease(ride!.u);
        ride!.u = Math.min(ride!.u, 0.999);
      } else if (shot === 'ride' || shot === 'transfer') {
        showBoard(li, true);
        startRide(li, k, true);
        if (shot === 'transfer') {
          const other = (interchanges.get(data.lines[li].stops[k].id) ?? []).find((x) => x !== li);
          if (other !== undefined) transfer(other, 0.5);
        }
      } else showBoard(null, true);
    }
    updateFocus(0, true);
    step(0);
    updateFocus(0, true);
    if (ride && !ride.xfer && shot !== 'glide') showPlatform();
    if (ride && shot === 'glide') showNext(ride);
    if (ride?.xfer) ride.xfer.u = Number(params.get('u') ?? 0.5);
    resize();
    step(0);
    board.finish();
    $('rt-clock').textContent = '08:42:10';
    refreshHud();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    guide.maybeStart();
    body.dataset.ready = '1';
    return;
  }

  // ---- Live loop -----------------------------------------------------------------------
  const statsEl = $('rt-stats');
  statsEl.hidden = !showStats;
  const times: number[] = [];
  let last = performance.now();
  let raf = 0;
  let probeStart = last;
  let statAt = 0;
  let clockAt = 0;
  const autoTier = !forcedTier && !savedTier();
  const pace = pacer();
  const loop = (ts: number) => {
    raf = requestAnimationFrame(loop);
    if (!pace(ts)) return;
    const ms = ts - last;
    last = ts;
    step(Math.min(0.1, ms / 1000));
    if (!pace.idle) times.push(ms);
    if (times.length > 180) times.shift();
    const p95 = () => [...times].sort((a, b) => a - b)[Math.floor(times.length * 0.95)] ?? 0;
    if (autoTier && ts - probeStart > 3000 && times.length > 60) {
      probeStart = ts;
      if (p95() > 40 && tier !== 'low') {
        tier = 'low';
        scene.setTier(tier);
        times.length = 0;
      }
    }
    if (ts - clockAt > 250) {
      clockAt = ts;
      const c = clockText();
      $('rt-clock').textContent = c;
      document.querySelectorAll('[data-clock]').forEach((e) => (e.textContent = c));
    }
    if (showStats && ts - statAt > 500) {
      statAt = ts;
      const avg = times.reduce((s, v) => s + v, 0) / times.length;
      statsEl.textContent = `FPS   ${(1000 / avg).toFixed(0)}\np95   ${p95().toFixed(1)} ms\nTIER  ${tier}\nCALLS ${scene.drawCalls()}`;
    }
  };
  const start = () => {
    last = performance.now();
    raf = requestAnimationFrame(loop);
  };
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    if (!document.hidden) {
      refreshVisited();
      start();
    }
  });

  refreshHud();
  if (arrival) {
    openU = 1;
    endOpening();
  } else {
    mode = 'opening';
    body.dataset.mode = 'opening';
    openU = 0;
    skipBtn.hidden = false;
    scene.setOpening(0);
    addEventListener('pointerdown', () => mode === 'opening' && skipOpening(), { once: true });
  }
  step(0);
  start();
  body.dataset.ready = '1';
  if (arrival) requestAnimationFrame(() => requestAnimationFrame(() => void arrival.play().then(() => guide.maybeStart())));
}

function lerpPose(a: Pose, b: Pose, u: number): Pose {
  return { pos: a.pos.clone().lerp(b.pos, u), look: a.look.clone().lerp(b.look, u) };
}

refreshHud();
if (staticMode) runStatic();
else void run3D();
