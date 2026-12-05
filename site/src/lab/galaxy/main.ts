// /lab/galaxy/ entry: the whole site as a slowly turning galaxy. Owns the camera, the expansion
// replay, semantic zoom, labels and the HUD; gl.ts draws. Falls back to the SVG map when WebGL2 or
// motion is unavailable.

import { startArrival } from '../warp-arrive.ts';
import { hasWebGL2, pickTier } from '../tier.ts';
import { load, save } from '../store.ts';
import * as sound from './sound.ts';
import { hash, rng } from './layout.ts';
import { F_RESOURCE, F_UNSURVEYED } from './types.ts';
import type { GalaxyData, GSystem, Tier } from './types.ts';
import { renderStatic } from './static2d.ts';
import { hexRgb, lookAt, mul, perspective, Renderer } from './gl.ts';
import type { Frame, Mat4 } from './gl.ts';
import { makeDust } from './dust.ts';
import { buildClaims } from './claims.ts';
import { coach, mountHelp, targetChip } from '../ui/coach.ts';
import { pacer } from '../pace.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const body = document.body;
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const frozen = !!shot;
const mobileShot = !!shot && shot.startsWith('mobile-');
const shotState = mobileShot ? shot!.slice(7) : shot;
if (frozen) body.classList.add('is-frozen');
const data: GalaxyData = JSON.parse($('gx-data').textContent!);
const { systems, factions, lanes } = data;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isStatic = params.has('static') || shot === 'static' || (!frozen && reduced) || !hasWebGL2();
const arrival = isStatic ? null : startArrival({ label: '星图 · GALAXY', reduced, colors: ['#f2f6ff', '#9fc8ff', '#52b6ff', '#ffb24a'] });
const returning = !frozen && load('galaxy-visited') === '1';
const forced = params.get('tier') as Tier | null;
let tier: Tier = forced && ['low', 'medium'].includes(forced) ? forced : frozen ? 'low' : pickTier();
const SETTINGS: Record<Tier, { dust: number; dpr: number; field: number }> = {
  medium: { dust: 90000, dpr: 1.5, field: 384 },
  low: { dust: 40000, dpr: 1, field: 320 },
};
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Rough text width in CSS px (CJK full width, Latin ~0.58em). */
const textW = (s: string, px: number) => {
  let w = 0;
  for (const ch of s) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.58;
  return w;
};

// ---- Time --------------------------------------------------------------------------
const DAY = 86400000;
const startMs = Date.parse(data.start);
// The build fixes "today"; carry the timeline on to the visitor's own date (shots stay fixed).
if (!frozen) {
  const now = new Date();
  const local = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - startMs) / DAY);
  if (local > data.span) data.span = local;
}
/** Days a colonisation takes to complete; replay runs from -GROW to span. */
const GROW = Math.max(0.15, data.span * 0.05);
const REPLAY_S = 9;
const dateOf = (day: number) => {
  const d = new Date(startMs + Math.floor(clamp(day, 0, data.span) + 1e-6) * DAY);
  return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`;
};
const fmtDate = (s?: string) => (s ? s.replace(/-/g, '.') : '');
/** First visit: the opening shows an empty galaxy, then the expansion replay plays once. */
let autoReplay = !returning && !frozen && !isStatic;
let day = autoReplay ? -GROW : data.span;
let playing = false;
let speed = 1;
/** Seconds of replay-time left during which colonisation rings may still show. */
let ringTail = 0;
const daysPerSec = () => ((data.span + GROW) / REPLAY_S) * speed;
const colonised = (s: GSystem, d = day) => (s.f < 0 ? 0 : smooth(s.d - GROW, s.d, d));

// ---- Static fallback ---------------------------------------------------------------------
const statEls = {
  pieces: $('r-pieces'),
  chapters: $('r-chapters'),
  pod: $('r-pod'),
  terms: $('r-terms'),
  ext: $('r-ext'),
};
$('r-pod-label').textContent = data.podMinutes ? '播客分钟' : '播客单集';
let lastCounts = '';
function paintResources() {
  let pieces = 0, chapters = 0, pod = 0, ext = 0;
  for (const s of systems) {
    if (s.f < 0 || colonised(s) < 0.5) continue;
    if (factions[s.f].foreign) ext++;
    else {
      pieces++;
      if (s.f === 1) chapters++;
      if (s.f === 2) pod += data.podMinutes ? (s.m ?? 0) : 1;
    }
  }
  const podText = data.podMinutes ? (pod < 10 ? pod.toFixed(1) : String(Math.round(pod))) : String(pod);
  const key = [pieces, chapters, podText, ext].join('|');
  if (key === lastCounts) return false;
  lastCounts = key;
  statEls.pieces.textContent = String(pieces);
  statEls.chapters.textContent = String(chapters);
  statEls.pod.textContent = podText;
  statEls.terms.textContent = String(data.terms);
  statEls.ext.textContent = String(ext);
  paintOutliner();
  paintLog();
  return true;
}

// ---- Outliner ------------------------------------------------------------------------
const frontierIdx = systems.map((s, i) => (s.f === F_UNSURVEYED ? i : -1)).filter((i) => i >= 0);
const outRows: HTMLElement[] = [];
const outList = $('gx-factions');
function buildOutliner() {
  const rows = factions.map((f, i) => ({ i, name: f.name, en: f.foreign ? '外部文明' : f.en, color: f.color }));
  if (frontierIdx.length) rows.push({ i: F_UNSURVEYED, name: '未勘测', en: 'FRONTIER', color: '#8a909c' });
  for (const r of rows) {
    const li = document.createElement('li');
    li.innerHTML = `<button type="button" style="--c:${r.color}"><i></i><span class="n">${esc(r.name)}<small>${esc(r.en)}</small></span><b>0</b><em><u></u></em></button>`;
    li.querySelector('button')!.addEventListener('click', () => {
      sound.tick(1.2);
      flyToSector(r.i);
      body.classList.remove('sheet-open');
    });
    li.dataset.f = String(r.i);
    outList.append(li);
    outRows.push(li);
  }
}
function paintOutliner() {
  const counts = new Map<number, number>();
  let total = 0;
  for (const s of systems)
    if (s.f >= 0 && colonised(s) >= 0.5) {
      counts.set(s.f, (counts.get(s.f) ?? 0) + 1);
      total++;
    }
  for (const li of outRows) {
    const f = Number(li.dataset.f);
    const n = f === F_UNSURVEYED ? frontierIdx.length : counts.get(f) ?? 0;
    li.querySelector('b')!.textContent = String(n);
    const share = f === F_UNSURVEYED ? 0 : total ? n / total : 0;
    (li.querySelector('u') as HTMLElement).style.width = `${(share * 100).toFixed(1)}%`;
    li.querySelector('em')!.setAttribute('title', f === F_UNSURVEYED ? '' : `${Math.round(share * 100)}%`);
    li.querySelector('small')!.dataset.share = f === F_UNSURVEYED ? '' : `${Math.round(share * 100)}%`;
  }
}

// ---- Event log ------------------------------------------------------------------------
/** Dated colonisations and contacts in order; the first entry of each platform is first contact. */
const events = systems
  .map((_, i) => i)
  .filter((i) => systems[i].f >= 0 && systems[i].dt)
  .sort((a, b) => systems[a].d - systems[b].d || a - b);
const firstContact = new Set<number>();
{
  const seen = new Set<number>();
  for (const i of events)
    if (factions[systems[i].f].foreign && !seen.has(systems[i].f)) {
      seen.add(systems[i].f);
      firstContact.add(i);
    }
}
const short = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
/** 「殖民」, 「首次接触」 or 「收录」 for system i. */
const verbOf = (i: number) => (firstContact.has(i) ? '首次接触' : factions[systems[i].f].foreign ? '收录' : '殖民');
const logList = $('gx-log-list');
let logKey = '';
const logShown = new Set<number>();
function paintLog() {
  const recent = events.filter((i) => colonised(systems[i]) >= 0.5).slice(-5).reverse();
  const key = recent.join(',');
  if (key === logKey) return;
  logKey = key;
  logList.innerHTML = recent
    .map((i) => {
      const s = systems[i];
      const f = factions[s.f];
      const head = firstContact.has(i) ? `首次接触 · ${esc(f.name)}` : `${verbOf(i)} · ${esc(short(s.t, 14))}`;
      const sub = firstContact.has(i) ? esc(short(s.t, 18)) : esc(f.name);
      const fresh = logShown.size && !logShown.has(i) ? ' class="is-new"' : '';
      return `<li${fresh}><button type="button" data-i="${i}" style="--c:${f.color}"><i></i><span>${head}<small>${sub}</small></span><time>${fmtDate(s.dt).slice(5)}</time></button></li>`;
    })
    .join('');
  for (const i of recent) logShown.add(i);
  if (!recent.length) logShown.add(-1);
}
logList.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  sound.tick(1.2);
  const i = Number(b.dataset.i);
  if (isStatic) {
    const s = systems[i];
    if (s.u) location.href = s.u;
  } else flyToSystem(i);
});

// ---- Outliner fold (desktop) -------------------------------------------------------------
let onLayout = () => {};
function setFolded(v: boolean) {
  body.classList.toggle('out-folded', v);
  if (!frozen) save('galaxy-outliner', v ? 'folded' : 'open');
  onLayout();
}
if (load('galaxy-outliner') === 'folded' && !frozen) body.classList.add('out-folded');
if (params.get('fold') === '1') body.classList.add('out-folded');
$('gx-fold').addEventListener('click', () => {
  sound.tick(0.9);
  setFolded(true);
});
$('gx-tab').addEventListener('click', () => {
  sound.tick(1.1);
  setFolded(false);
});

// ---- Panel ---------------------------------------------------------------------------
const panel = $('gx-panel');
let selected = -1;
function kicker(s: GSystem) {
  if (s.f === F_RESOURCE) return `资源 RESOURCE · ${s.s}`;
  if (s.f === F_UNSURVEYED) return `未勘测 FRONTIER · ${s.g}`;
  const f = factions[s.f];
  if (f.foreign) return `外部文明 · ${f.name}`;
  if (s.f === 1) return `${f.name} ${f.en} · ${s.g}${s.n ? ` · 第 ${s.n} 章` : ''}`;
  if (s.f === 2) return `${f.name} ${f.en} · ${s.g}${s.n ? ` · 第 ${s.n} 期` : ''}`;
  return `${f.name} ${f.en}`;
}
function showPanel(i: number) {
  const s = systems[i];
  const color = s.f >= 0 ? factions[s.f].color : s.f === F_RESOURCE ? '#8fd8ff' : '#8a909c';
  panel.style.setProperty('--c', color);
  $('p-kicker').textContent = kicker(s);
  $('p-title').textContent = s.t;
  $('p-en').textContent = s.e ?? '';
  $('p-badge').textContent = s.s ?? '';
  $('p-badge').hidden = !s.s;
  $('p-date').textContent =
    s.f === F_UNSURVEYED ? '尚无译文' : s.f === F_RESOURCE ? '' : s.dt ? `${factions[s.f]?.foreign ? '收录于' : '殖民于'} ${fmtDate(s.dt)}` : '';
  $('p-line').textContent = s.l ?? '';
  $('p-line').hidden = !s.l;
  const go = $<HTMLAnchorElement>('p-go');
  go.hidden = !s.u;
  if (s.u) {
    go.href = s.u;
    go.firstChild!.textContent = s.ext ? `前往 ${s.s ?? ''} ` : '进入阅读 ';
    if (s.ext) {
      go.target = '_blank';
      go.rel = 'noopener';
    } else {
      go.removeAttribute('target');
      go.removeAttribute('rel');
    }
  }
  panel.hidden = false;
  requestAnimationFrame(() => panel.classList.add('is-open'));
}
function select(i: number) {
  selected = i;
  body.classList.toggle('has-panel', i >= 0);
  if (i < 0) {
    panel.classList.remove('is-open');
    panel.hidden = true;
  } else showPanel(i);
  onLayout();
}
$('gx-panel-close').addEventListener('click', () => {
  sound.tick(0.8);
  select(-1);
});
$('p-fly').addEventListener('click', () => selected >= 0 && flyToSystem(selected));

// ---- Sound toggle -----------------------------------------------------------------------
const soundBtn = $('gx-sound');
function paintSound() {
  const on = sound.unlocked() && !sound.isMuted();
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.querySelector('b')!.textContent = on ? '开' : '关';
}
soundBtn.addEventListener('click', () => {
  if (!sound.unlocked()) {
    sound.unlock();
    if (sound.isMuted()) sound.setMuted(false);
  } else sound.setMuted(!sound.isMuted());
  setTimeout(paintSound, 80);
});
sound.onMute(paintSound);
const firstGesture = () => {
  sound.unlock();
  setTimeout(paintSound, 80);
};
document.addEventListener('pointerdown', firstGesture, { once: true });
document.addEventListener('keydown', firstGesture, { once: true });

// ---- Search ----------------------------------------------------------------------------
const q = $<HTMLInputElement>('gx-q');
const results = $('gx-results');
let hits: number[] = [];
let hitSel = 0;
function runSearch() {
  const v = q.value.trim().toLowerCase();
  hits = [];
  if (v) {
    const scored: [number, number][] = [];
    systems.forEach((s, i) => {
      const hay = `${s.t} ${s.e ?? ''} ${s.g}`.toLowerCase();
      const at = hay.indexOf(v);
      if (at < 0) return;
      const rank = (s.f >= 0 ? 0 : s.f === F_RESOURCE ? 1 : 2) * 1000 + at;
      scored.push([rank, i]);
    });
    hits = scored.sort((a, b) => a[0] - b[0]).slice(0, 8).map((x) => x[1]);
  }
  hitSel = 0;
  results.innerHTML = hits
    .map((i, k) => {
      const s = systems[i];
      const c = s.f >= 0 ? factions[s.f].color : s.f === F_RESOURCE ? '#8fd8ff' : '#8a909c';
      const tag = s.f >= 0 ? factions[s.f].name : s.f === F_RESOURCE ? '术语' : '未勘测';
      return `<li><button type="button" data-i="${i}" aria-selected="${k === 0}" style="--c:${c}"><i></i>${esc(s.t)}<small>${esc(tag)}</small></button></li>`;
    })
    .join('');
  results.hidden = !hits.length && !v;
  if (v && !hits.length) results.innerHTML = '<li class="none">没有找到星系</li>';
}
q.addEventListener('input', () => {
  sound.tick(1.6);
  runSearch();
});
q.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    hitSel = clamp(hitSel + (e.key === 'ArrowDown' ? 1 : -1), 0, Math.max(0, hits.length - 1));
    results.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-selected', String(k === hitSel)));
  } else if (e.key === 'Enter' && hits.length) {
    choose(hits[hitSel]);
  } else if (e.key === 'Escape') {
    q.value = '';
    runSearch();
    q.blur();
  }
  e.stopPropagation();
});
results.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (b) choose(Number(b.dataset.i));
});
function choose(i: number) {
  results.hidden = true;
  q.blur();
  if (isStatic) {
    const s = systems[i];
    if (s.u) location.href = s.u;
    return;
  }
  select(i);
  flyToSystem(i);
}

// ---- Mobile sheet ---------------------------------------------------------------------
$('gx-sheet-btn').addEventListener('click', () => {
  sound.tick();
  body.classList.toggle('sheet-open');
});
$('gx-sheet-close').addEventListener('click', () => body.classList.remove('sheet-open'));

// Camera actions used by the HUD; startLive() replaces them.
let flyToSystem: (i: number) => void = () => {};
let flyToSector: (f: number) => void = () => {};
// Screen circle of one well-placed clickable system, for the guide; startLive() replaces it.
let exampleSystem: () => { x: number; y: number; r: number } | null = () => null;

// ---- How to use the page: gesture row, first-visit guide, help ---------------------------
const touch = mobileShot || matchMedia('(pointer: coarse)').matches;
if (touch) {
  $('gx-hint').innerHTML = '<span><b>拖动</b> 平移</span><span><b>双指</b> 旋转 · 缩放</span><span><b>点按</b> 星系 查看</span><span><b>双击</b> 飞往</span>';
}
const visible = (...ids: string[]) => () => {
  for (const id of ids) {
    const r = $(id).getBoundingClientRect();
    if (r.width && r.height && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight) return { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  return null;
};
const guide = coach('galaxy', [
  {
    title: '这是全站星图',
    body: '每一颗亮星是一篇已译的文章、一章小说或一期播客；颜色就是它所属的栏目，这里叫“势力”。',
  },
  {
    target: () => exampleSystem(),
    title: touch ? '点按一颗星' : '点击一颗星',
    body: touch
      ? '点按星系打开资料卡，再点「进入阅读」去读原文；双击飞过去。单指拖动平移，双指旋转和缩放。'
      : '鼠标移到星上会显示它的名字；点击打开资料卡，再点「进入阅读」去读原文，双击飞过去。拖动平移，滚轮缩放，右键拖动旋转。',
  },
  {
    target: visible('gx-outliner', 'gx-sheet-btn', 'gx-tab'),
    title: '按势力浏览',
    body: '点一个势力，镜头飞到它的星区；数字是它已有的译文数。',
  },
  {
    target: visible('gx-time'),
    title: '回放扩张史',
    body: '按「回放」重看文库从第一篇译文到今天的扩张，拖动滑块跳到任意一天。右上角的 ? 会再次打开这份说明。',
  },
], { chrome: ['.gx-hud'], toggleIn: '#gx-tools' });
mountHelp(() => guide.start(), $('gx-tools'));

buildOutliner();
paintResources();
paintOutliner();
paintSound();

if (isStatic) {
  body.classList.add('is-static');
  body.dataset.phase = 'live';
  renderStatic($('gx-static'), data);
  $('gx-canvas').hidden = true;
  $('gx-date').textContent = dateOf(data.span);
  body.dataset.ready = '1';
  guide.maybeStart();
} else {
  try {
    startLive();
  } catch (err) {
    console.error(err);
    body.classList.add('is-static');
    body.dataset.phase = 'live';
    renderStatic($('gx-static'), data);
    $('gx-canvas').hidden = true;
    body.dataset.ready = '1';
    void arrival?.play();
    guide.maybeStart();
  }
}


function startLive() {
  const canvas = $<HTMLCanvasElement>('gx-canvas');
  const set = () => SETTINGS[tier];
  const r = new Renderer(canvas, factions.map((f) => f.color), set().field);
  const loadDust = () => {
    const d = makeDust(set().dust);
    r.setDust(d.data, d.darkFrom);
  };
  loadDust();

  // ---- Camera ----
  const FOV = (40 * Math.PI) / 180;
  const TAN = Math.tan(FOV / 2);
  interface Cam { x: number; y: number; d: number; yaw: number; tilt: number }
  const aspect = () => innerWidth / Math.max(1, innerHeight);
  let dpr = 1;
  let W = 0, H = 0;
  let pxDev = 1;
  let vp: Mat4 = new Float32Array(16);
  let eye = [0, 0, 1];
  let basis = { F: [0, 0, -1], R: [1, 0, 0], U: [0, 1, 0] };

  // ---- Framing ----
  // The galaxy is framed in the free area between the top bar, the outliner and the time bar (and
  // the panel when looking at a sector or system) by shifting the projection centre: `lens` is the
  // NDC offset of the camera target from the middle of the canvas.
  interface Rect { l: number; t: number; r: number; b: number; rp: number; bp: number }
  let free: Rect = { l: 0, t: 0, r: innerWidth, b: innerHeight, rp: innerWidth, bp: innerHeight };
  const lens = [0, 0];
  const phone = () => innerWidth <= 720;
  function measureFree() {
    const top = document.querySelector<HTMLElement>('.gx-top')!;
    const time = $('gx-time');
    const f: Rect = { l: 0, t: top.offsetTop + top.offsetHeight, r: innerWidth, b: time.offsetTop, rp: innerWidth, bp: 0 };
    if (phone()) {
      f.b = Math.min(f.b, $('gx-sheet-btn').offsetTop);
      f.bp = selected >= 0 ? Math.min(f.b, panel.offsetTop) : f.b;
    } else {
      const side = body.classList.contains('out-folded') ? $('gx-tab') : $('gx-outliner');
      f.l = side.offsetLeft + side.offsetWidth;
      f.rp = selected >= 0 ? panel.offsetLeft : f.r;
      f.bp = f.b;
    }
    const m = 8;
    free = { l: f.l + m, t: f.t + m, r: f.r - m, b: f.b - m, rp: f.rp - m, bp: f.bp - m };
  }
  /** Lens offset for the current goal: the panel only counts once the view is closer than the galaxy. */
  function lensGoal(): [number, number] {
    const near = goal.d < 1.25;
    const r = near ? free.rp : free.r, b = near ? free.bp : free.b;
    return [((free.l + r) / W) - 1, 1 - ((free.t + b) / H)];
  }
  const homeCam = (): Cam => {
    const portrait = aspect() < 1;
    const tilt = portrait ? 0.32 : 0.86;
    const R = portrait ? 1.32 : 1.3;
    const fw = Math.max(120, free.r - free.l), fh = Math.max(120, free.b - free.t);
    const d = Math.max((R * H) / (fw * TAN), (R * Math.cos(tilt) * 1.28 * H) / (fh * TAN));
    return { x: 0, y: portrait ? 0 : -0.04, d: clamp(d, 2.2, 8.5), yaw: 0, tilt };
  };
  let rate = 10;
  let drift = 0; // slow turning, accumulated into yaw
  /** The camera sits at the home framing (re-framed on resize until the visitor moves it). */
  let atHome = true;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, set().dpr);
    W = innerWidth;
    H = innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    pxDev = canvas.height / (2 * TAN);
  }
  resize();
  measureFree();
  const cam: Cam = homeCam();
  const goal: Cam = { ...cam };
  [lens[0], lens[1]] = lensGoal();
  onLayout = () => {
    measureFree();
    if (atHome) Object.assign(goal, homeCam(), { yaw: goal.yaw });
  };
  addEventListener('resize', () => {
    resize();
    onLayout();
    dirty = true;
  });

  function updateCamera() {
    const yaw = cam.yaw + drift;
    const st = Math.sin(cam.tilt), ct = Math.cos(cam.tilt);
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    eye = [cam.x + cam.d * st * sy, cam.y - cam.d * st * cy, cam.d * ct];
    const up = [-sy, cy, 0];
    const view = lookAt(eye, [cam.x, cam.y, 0], up);
    const proj = perspective(FOV, W / Math.max(1, H), cam.d * 0.02, cam.d * 6 + 4);
    proj[8] -= lens[0];
    proj[9] -= lens[1];
    vp = mul(proj, view);
    const F = [cam.x - eye[0], cam.y - eye[1], -eye[2]];
    const fl = Math.hypot(F[0], F[1], F[2]);
    F[0] /= fl; F[1] /= fl; F[2] /= fl;
    // Right = F × up, Up = R × F.
    let R = [F[1] * up[2] - F[2] * up[1], F[2] * up[0] - F[0] * up[2], F[0] * up[1] - F[1] * up[0]];
    const rl = Math.hypot(R[0], R[1], R[2]) || 1;
    R = R.map((v) => v / rl);
    const U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
    basis = { F, R, U };
  }
  /** World → CSS pixels; w <= 0 means behind the camera. */
  function project(x: number, y: number, z = 0): [number, number, number] {
    const m = vp;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [((cx / cw + 1) / 2) * W, ((1 - cy / cw) / 2) * H, cw];
  }
  function screenToPlane(sx: number, sy: number): [number, number] | null {
    const nx = (sx / W) * 2 - 1 - lens[0], ny = 1 - (sy / H) * 2 - lens[1];
    const a = W / H;
    const { F, R, U } = basis;
    const d = [0, 1, 2].map((k) => F[k] + R[k] * nx * TAN * a + U[k] * ny * TAN);
    if (d[2] > -1e-4) return null;
    const t = -eye[2] / d[2];
    return [eye[0] + d[0] * t, eye[1] + d[1] * t];
  }
  const levelOf = (d: number) => (d > 1.7 ? 'galaxy' : d > 0.3 ? 'sector' : 'system');
  const LEVEL_TEXT: Record<string, string> = { galaxy: '星系 GALAXY', sector: '星区 SECTOR', system: '恒星系 SYSTEM' };

  flyToSystem = (i: number) => {
    const s = systems[i];
    select(i);
    if (levelOf(goal.d) !== 'system') sound.whoosh(true);
    Object.assign(goal, { x: s.x, y: s.y, d: 0.09, tilt: Math.max(goal.tilt, 0.95) });
    rate = 2.4;
    atHome = following = false;
    skipOpening();
  };
  function sectorOf(f: number) {
    const own = systems.filter((s) => s.f === f);
    const x = own.reduce((a, s) => a + s.x, 0) / Math.max(1, own.length);
    const y = own.reduce((a, s) => a + s.y, 0) / Math.max(1, own.length);
    const ext = Math.max(0.12, ...own.map((s) => Math.hypot(s.x - x, s.y - y)));
    const a = aspect();
    return { x, y, d: clamp((ext * 1.5) / (TAN * Math.min(1, a)), 0.55, 1.65) };
  }
  flyToSector = (f: number) => {
    const s = sectorOf(f);
    sound.whoosh(s.d < goal.d);
    Object.assign(goal, s);
    goal.tilt = clamp(goal.tilt, 0.6, 0.9);
    rate = 2.4;
    atHome = following = false;
    select(-1);
    skipOpening();
  };
  function home() {
    Object.assign(goal, homeCam(), { yaw: goal.yaw });
    rate = 2.4;
    atHome = true;
    sound.whoosh(false);
  }

  // ---- Opening ----
  const OPEN_S = returning ? 1.5 : 4;
  let openU = arrival || (frozen && shotState !== 'opening') ? 1 : 0;
  if (shotState === 'opening') openU = clamp(Number(params.get('u') ?? 0.5), 0, 1);
  function skipOpening() {
    if (openU < 1 && !frozen) openU = 1;
  }
  $('gx-skip').addEventListener('click', skipOpening);

  // ---- Replay captions and camera follow ----
  // Each colonisation during the replay gets a short caption near its system; captions stack
  // upwards so they never overlap and fade after ~1.5 s. While the visitor leaves the camera alone
  // it leans gently towards where the activity is.
  const CAP_LIFE = 1.9;
  const capLayer = $('gx-captions');
  const caps: { i: number; born: number; el: HTMLElement; w: number }[] = [];
  let following = false;
  function addCaption(i: number, born: number) {
    const s = systems[i];
    const f = factions[s.f];
    const head = `${verbOf(i)} · ${short(s.t, phone() ? 9 : f.foreign ? 12 : 16)} · ${f.name}`;
    const el = document.createElement('div');
    el.className = 'gx-cap';
    el.style.setProperty('--c', f.color);
    el.innerHTML = `<b>${esc(head)}</b><small>${fmtDate(s.dt)}</small>`;
    capLayer.append(el);
    caps.push({ i, born, el, w: textW(head, 12) + 26 });
  }
  function clearCaptions() {
    for (const c of caps) c.el.remove();
    caps.length = 0;
  }
  const capAge = (now: number, c: { born: number }) => now - c.born;
  function paintCaptions() {
    const placed: [number, number, number, number][] = [];
    const H_CAP = 36;
    for (let k = 0; k < caps.length; k++) {
      const c = caps[k];
      const age = capAge(t, c);
      if (age > CAP_LIFE || sw[c.i] <= 0) {
        if (age > CAP_LIFE) {
          c.el.remove();
          caps.splice(k--, 1);
        } else c.el.style.opacity = '0';
        continue;
      }
      let x = sx[c.i] + 18;
      if (x + c.w > free.r) x = sx[c.i] - 18 - c.w;
      x = clamp(x, free.l, Math.max(free.l, free.r - c.w));
      let y = clamp(sy[c.i] - 12 - H_CAP, free.t, free.b - H_CAP);
      // Stack: move up past anything already placed that overlaps; below the top edge, go down.
      for (let guard = 0; guard < 12; guard++) {
        const hit = placed.find((p) => x < p[2] && x + c.w > p[0] && y < p[3] + 4 && y + H_CAP + 4 > p[1]);
        if (!hit) break;
        y = hit[1] - H_CAP - 6;
        if (y < free.t) y = Math.max(...placed.map((p) => p[3])) + 6;
      }
      placed.push([x, y, x + c.w, y + H_CAP]);
      const a = smooth(0, 0.18, age) * (1 - smooth(1.35, CAP_LIFE, age));
      c.el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      c.el.style.opacity = a.toFixed(3);
      c.el.style.setProperty('--lx', `${Math.round(sx[c.i] - x)}px`);
      c.el.classList.toggle('is-left', x < sx[c.i]);
    }
  }
  /** Where the camera leans during a replay: a little towards the newest colonisations. */
  function followGoal() {
    const h = homeCam();
    let x = 0, y = 0, w = 0;
    for (const c of caps) {
      const k = Math.max(0, 1 - capAge(t, c) / CAP_LIFE);
      x += systems[c.i].x * k;
      y += systems[c.i].y * k;
      w += k;
    }
    if (w > 0) {
      const lean = phone() ? 0.18 : 0.3;
      h.x += (x / w - h.x) * lean * Math.min(1, w);
      h.y += (y / w - h.y) * lean * Math.min(1, w);
      h.d *= 1 - 0.1 * Math.min(1, w);
    }
    return h;
  }
  function startReplay() {
    day = -GROW;
    crossed.clear();
    clearCaptions();
    playing = true;
    ringTail = 99;
    following = atHome;
    paintPlay();
  }

  // ---- Shots ----
  let t = frozen ? 14 : 0;
  if (frozen) {
    if (shotState === 'replay' || shotState === 'replay-caption') {
      const d = params.get('d');
      day = d ? (Date.parse(d) - startMs) / DAY : data.span / 2;
      ringTail = 99;
      if (shotState === 'replay-caption') {
        // The captions a running replay would show at this moment, oldest first.
        const secs = (data.span + GROW) / REPLAY_S;
        events
          .map((i) => ({ i, age: (day - (systems[i].d - GROW)) / secs }))
          .filter((e) => e.age >= 0 && e.age < CAP_LIFE * 0.8)
          .sort((a, b) => b.age - a.age)
          .forEach((e) => addCaption(e.i, t - e.age));
        Object.assign(cam, followGoal());
      }
    } else if (shotState === 'sector') {
      const f = factions.findIndex((x) => x.key === params.get('s'));
      Object.assign(cam, sectorOf(f >= 0 ? f : 0));
      cam.tilt = 0.8;
    } else if (shotState === 'system') {
      const i = systems.findIndex((s) => s.k === params.get('key'));
      if (i >= 0) {
        select(i);
        Object.assign(cam, { x: systems[i].x, y: systems[i].y, d: 0.09, tilt: 0.95 });
      }
    }
    Object.assign(goal, cam);
    body.classList.add('is-frozen');
  }
  scrubSync();

  // ---- Time controls ----
  const playBtn = $('gx-play');
  const scrub = $<HTMLInputElement>('gx-scrub');
  function scrubSync() {
    const el = $<HTMLInputElement>('gx-scrub');
    el.value = String(Math.round(((day + GROW) / (data.span + GROW)) * 1000));
    $('gx-date').textContent = dateOf(day);
  }
  function paintPlay() {
    playBtn.textContent = playing ? '❚❚ 暂停' : '▶ 回放';
    playBtn.setAttribute('aria-label', playing ? '暂停' : '回放');
    body.classList.toggle('is-playing', playing);
  }
  playBtn.addEventListener('click', () => {
    sound.tick(1.3);
    skipOpening();
    autoReplay = false;
    if (playing) playing = false;
    else if (day >= data.span - 1e-3) startReplay();
    else {
      playing = true;
      ringTail = 99;
    }
    paintPlay();
  });
  document.querySelectorAll<HTMLButtonElement>('.gx-speed button').forEach((b) =>
    b.addEventListener('click', () => {
      speed = Number(b.dataset.speed);
      sound.tick(1 + speed * 0.15);
      document.querySelectorAll('.gx-speed button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }),
  );
  scrub.addEventListener('input', () => {
    skipOpening();
    autoReplay = following = false;
    clearCaptions();
    day = (Number(scrub.value) / 1000) * (data.span + GROW) - GROW;
    playing = false;
    ringTail = 99;
    resetCrossed();
    paintPlay();
    $('gx-date').textContent = dateOf(day);
  });
  scrub.addEventListener('change', () => (ringTail = 2.5));
  /** Systems whose colonisation moment has passed (for chimes). */
  const crossed = new Set<number>();
  function resetCrossed() {
    crossed.clear();
    systems.forEach((s, i) => s.f >= 0 && day > s.d - GROW && crossed.add(i));
  }
  resetCrossed();
  paintPlay();

  // ---- Input ----
  const pointers = new Map<number, { x: number; y: number }>();
  let drag: null | { mode: 'pan' | 'rot'; plane: [number, number] | null; x: number; y: number; moved: number; t0: number } = null;
  let pinch: null | { dist: number; ang: number; mid: [number, number] } = null;
  let lastTap = { t: 0, x: 0, y: 0 };
  let hover = -1;
  let mouse = { x: -1, y: -1 };
  const isUI = (e: Event) => (e.target as HTMLElement) !== canvas;

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (openU < 1) return skipOpening();
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    rate = 10;
    if (pointers.size === 1) {
      Object.assign(goal, cam);
      const rot = e.button === 2 || e.shiftKey || e.ctrlKey;
      drag = { mode: rot ? 'rot' : 'pan', plane: screenToPlane(e.clientX, e.clientY), x: e.clientX, y: e.clientY, moved: 0, t0: performance.now() };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), mid: [(a.x + b.x) / 2, (a.y + b.y) / 2] };
      if (drag) drag.moved = 99;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    mouse = { x: e.clientX, y: e.clientY };
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const mid: [number, number] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      const P = screenToPlane(mid[0], mid[1]);
      const k = clamp(pinch.dist / Math.max(1, dist), 0.5, 2);
      if (P) zoomAbout(P, k, true);
      let da = ang - pinch.ang;
      if (da > Math.PI) da -= 2 * Math.PI;
      if (da < -Math.PI) da += 2 * Math.PI;
      cam.yaw -= da;
      goal.yaw = cam.yaw;
      updateCamera();
      const P0 = screenToPlane(pinch.mid[0], pinch.mid[1]);
      const P1 = screenToPlane(mid[0], mid[1]);
      if (P0 && P1) pan(P0[0] - P1[0], P0[1] - P1[1]);
      pinch = { dist, ang, mid };
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.mode === 'rot') {
      atHome = following = false;
      cam.yaw -= dx * 0.005;
      cam.tilt = clamp(cam.tilt + dy * 0.004, 0.08, 1.2);
      goal.yaw = cam.yaw;
      goal.tilt = cam.tilt;
    } else if (drag.plane) {
      updateCamera();
      const P1 = screenToPlane(e.clientX, e.clientY);
      if (P1) pan(drag.plane[0] - P1[0], drag.plane[1] - P1[1]);
    }
  });
  function pan(dx: number, dy: number) {
    atHome = following = false;
    cam.x += dx;
    cam.y += dy;
    const l = Math.hypot(cam.x, cam.y);
    if (l > 1.5) {
      cam.x *= 1.5 / l;
      cam.y *= 1.5 / l;
    }
    goal.x = cam.x;
    goal.y = cam.y;
  }
  function zoomAbout(P: [number, number], k: number, immediate: boolean) {
    atHome = following = false;
    const nd = clamp(goal.d * k, 0.035, 9);
    k = nd / goal.d;
    goal.x = P[0] + (goal.x - P[0]) * k;
    goal.y = P[1] + (goal.y - P[1]) * k;
    goal.d = nd;
    if (immediate) Object.assign(cam, { x: goal.x, y: goal.y, d: goal.d });
  }
  const endPointer = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && pointers.size === 0) {
      if (drag.moved < 8 && performance.now() - drag.t0 < 500 && e.type === 'pointerup') {
        const now = performance.now();
        const dbl = now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24;
        lastTap = { t: dbl ? 0 : now, x: e.clientX, y: e.clientY };
        tap(e.clientX, e.clientY, e.pointerType !== 'mouse', dbl);
      }
      drag = null;
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', () => (mouse = { x: -1, y: -1 }));
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      skipOpening();
      const P = screenToPlane(e.clientX, e.clientY);
      const k = Math.exp(clamp(e.deltaY * (e.deltaMode === 1 ? 33 : 1), -200, 200) * 0.0016);
      rate = 9;
      if (P) zoomAbout(P, k, false);
    },
    { passive: false },
  );
  addEventListener('keydown', (e) => {
    if (isUI(e) && (e.target as HTMLElement).tagName === 'INPUT') return;
    skipOpening();
    if (e.key === 'Escape') {
      if (selected >= 0) select(-1);
      else home();
    } else if (e.key === '+' || e.key === '=') zoomAbout([goal.x, goal.y], 0.7, false);
    else if (e.key === '-') zoomAbout([goal.x, goal.y], 1.4, false);
    else if (e.key === ' ' && (e.target as HTMLElement).tagName !== 'BUTTON') {
      e.preventDefault();
      playBtn.click();
    }
  });
  addEventListener('pointerdown', (e) => {
    if (!(e.target as HTMLElement).closest('.gx-search')) results.hidden = true;
  });

  function pick(x: number, y: number, touch: boolean): number {
    let best = -1;
    let bd = touch ? 28 : 18;
    for (let i = 0; i < systems.length; i++) {
      const s = systems[i];
      if (vis[i] < 0.15) continue;
      if (s.f === F_RESOURCE && cam.d > 1.2) continue;
      if (s.f === F_UNSURVEYED && cam.d > 1.9) continue;
      const d = Math.hypot(sx[i] - x, sy[i] - y) + (s.f < 0 ? 6 : 0);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }
  function tap(x: number, y: number, touch: boolean, dbl: boolean) {
    const i = pick(x, y, touch);
    if (dbl) {
      if (i >= 0) flyToSystem(i);
      else {
        const P = screenToPlane(x, y);
        rate = 3;
        if (P) zoomAbout(P, 0.45, false);
      }
      return;
    }
    if (i < 0) {
      if (selected >= 0) sound.tick(0.7);
      select(-1);
      return;
    }
    const s = systems[i];
    sound.tick(1.4);
    select(i);
    if (s.ext && s.u) window.open(s.u, '_blank', 'noopener');
  }

  // ---- Per-system render state ----
  const N = systems.length;
  const sx = new Float32Array(N), sy = new Float32Array(N), sw = new Float32Array(N);
  const vis = new Float32Array(N);
  const rgb = systems.map((s) => (s.f >= 0 ? hexRgb(factions[s.f].color) : s.f === F_RESOURCE ? [0.55, 0.82, 1] : [0.55, 0.58, 0.64]));
  const radial = systems.map((s) => Math.hypot(s.x, s.y));
  const ignite = radial.map((r) => 0.3 + 0.32 * clamp(r / 1.2, 0, 1));
  const baseSize = systems.map((s) =>
    s.f === F_RESOURCE ? 9 : s.f === F_UNSURVEYED ? 13 : s.f >= 0 && factions[s.f].foreign ? 22 : s.i >= 3 ? 30 : 25,
  );
  const points = new Float32Array((N + 16) * 10);
  const claims = buildClaims(data);
  const splats = new Float32Array((N + claims.length + 2000) * 5);
  const laneBuf = new Float32Array(lanes.length * 16);
  const rings = new Float32Array((N + 24) * 9);
  // Planets for any system: seeded by key.
  const PLANET_COLORS = [[0.85, 0.6, 0.4], [0.5, 0.7, 1], [0.75, 0.82, 0.7], [0.95, 0.85, 0.6], [0.6, 0.5, 0.85], [0.9, 0.5, 0.45]];
  function planetsOf(i: number) {
    const g = rng(hash(systems[i].k));
    const n = 2 + Math.floor(g() * 4);
    return Array.from({ length: n }, (_, k) => {
      const a = 0.007 + k * 0.0055 + g() * 0.002;
      return { a, size: 0.0006 + g() * 0.0011, col: PLANET_COLORS[Math.floor(g() * PLANET_COLORS.length)], speed: 0.05 / Math.pow(a * 60, 1.5), phase: g() * Math.PI * 2 };
    });
  }
  let planetCache: { i: number; list: ReturnType<typeof planetsOf> } = { i: -1, list: [] };
  let fieldKey = '';
  /** Rough on-screen radius of one system's territory, for keeping faction names off it. */
  let terrPx = 30;
  let dirty = true;

  // ---- Labels ----
  const labelLayer = $('gx-labels');
  const pool: HTMLElement[] = [];
  function labelEl(k: number) {
    while (pool.length <= k) {
      const el = document.createElement('div');
      el.className = 'gx-label';
      labelLayer.append(el);
      pool.push(el);
    }
    return pool[k];
  }
  function paintLabels(level: string) {
    interface Cand { pri: number; x: number; y: number; w: number; h: number; html: string; cls: string; color: string; center: boolean }
    const cands: Cand[] = [];
    const show = openU > 0.8 ? smooth(0.8, 0.95, openU) : 0;
    if (show > 0) {
      // Faction labels at galaxy zoom.
      if (cam.d > 1.25) {
        const core = project(0, 0);
        factions.forEach((f, fi) => {
          // Centroid on screen, pushed away from the galactic core past the faction's own systems.
          let x = 0, y = 0, n = 0;
          systems.forEach((s, i) => {
            if (s.f === fi && colonised(s) > 0.5 && sw[i] > 0) {
              x += sx[i];
              y += sy[i];
              n++;
            }
          });
          if (!n) return;
          x /= n;
          y /= n;
          let spread = 0;
          systems.forEach((s, i) => s.f === fi && colonised(s) > 0.5 && sw[i] > 0 && (spread = Math.max(spread, Math.hypot(sx[i] - x, sy[i] - y))));
          let dx = x - core[0], dy = y - core[1];
          const dl = Math.hypot(dx, dy);
          if (dl < 1) [dx, dy] = [0, -1];
          else [dx, dy] = [dx / dl, dy / dl];
          const fs = f.foreign ? 13 : 20;
          const push = spread + terrPx + (f.foreign ? 26 : 34);
          const px = x + dx * push * 1.15;
          let py = y + dy * push - (fs + 18) / 2;
          // Near the bottom HUD, put the name on the inner side instead.
          if (py + fs + 18 > free.b) py = y - push - (fs + 18);
          const off = 0;
          const html = f.foreign ? `${esc(f.name)}<small>外部文明 · ${n}</small>` : `${esc(f.name)}<small>${f.en} · ${n}</small>`;
          cands.push({ pri: f.foreign ? 600 : 700, x: px, y: py + off, w: Math.max(textW(f.name, fs), f.foreign ? 96 : 80) + 12, h: fs + 22, html, cls: f.foreign ? 'is-faction is-foreign' : 'is-faction', color: f.color, center: true });
        });
        if (frontierIdx.length) {
          const s = systems[frontierIdx[Math.floor(frontierIdx.length * 0.62)]];
          const [px, py, w] = project(s.x, s.y);
          if (w > 0)
            cands.push({ pri: 550, x: px, y: py + 26, w: 210, h: 30, html: `未勘测星域<small>${esc(data.frontier)} · ${frontierIdx.length}</small>`, cls: 'is-faction is-frontier', color: '#9aa1ad', center: true });
        }
      }
      for (let i = 0; i < N; i++) {
        if (vis[i] < 0.3 || sw[i] <= 0) continue;
        const s = systems[i];
        const special = i === selected ? 2000 : i === hover ? 1500 : 0;
        const need = s.i >= 3 ? 1.7 : s.i === 2 ? 1.5 : s.i === 1 ? 0.5 : 0.36;
        if (!special && (cam.d > need || (s.f >= 0 && colonised(s) < 0.5))) continue;
        const x = sx[i], y = sy[i];
        if (x < -50 || y < -20 || x > W + 50 || y > H + 20) continue;
        const color = s.f >= 0 ? factions[s.f].color : s.f === F_RESOURCE ? '#8fd8ff' : '#9aa1ad';
        const title = s.t.length > 18 ? s.t.slice(0, 17) + '…' : s.t;
        const fs = s.i >= 2 ? 13 : 11;
        const cls = s.f === F_UNSURVEYED ? 'is-unsurveyed' : s.f === F_RESOURCE ? 'is-term' : '';
        const dc = Math.hypot(x - W / 2, y - H / 2);
        cands.push({ pri: special + s.i * 100 - dc / 20, x: x + 11, y: y - 9, w: textW(title, fs) + 6, h: fs + 6, html: esc(title), cls: cls + (i === selected ? ' is-selected' : ''), color, center: false });
      }
    }
    cands.sort((a, b) => b.pri - a.pri);
    const placed: [number, number, number, number][] = [];
    let k = 0;
    for (const c of cands) {
      if (k >= 48) break;
      if (c.center) {
        c.x = clamp(c.x, free.l + c.w / 2, Math.max(free.l + c.w / 2, free.r - c.w / 2));
        c.y = clamp(c.y, free.t, Math.max(free.t, free.b - c.h));
      }
      const x0 = c.center ? c.x - c.w / 2 : c.x;
      const rect: [number, number, number, number] = [x0, c.y, x0 + c.w, c.y + c.h];
      if (placed.some((p) => rect[0] < p[2] && rect[2] > p[0] && rect[1] < p[3] && rect[3] > p[1])) continue;
      placed.push(rect);
      const el = labelEl(k++);
      if (el.dataset.html !== c.html) {
        el.innerHTML = c.html;
        el.dataset.html = c.html;
      }
      el.className = `gx-label ${c.cls}${c.center ? ' is-center' : ''}`;
      el.style.setProperty('--c', c.color);
      el.style.transform = `translate3d(${Math.round(c.x)}px, ${Math.round(c.y)}px, 0)`;
      el.style.opacity = String(show);
      el.hidden = false;
    }
    for (let j = k; j < pool.length; j++) pool[j].hidden = true;
    void level;
  }

  // ---- Stats ----
  const statsOn = params.get('stats') === '1';
  const statsEl = $('gx-stats');
  statsEl.hidden = !statsOn;
  const frameTimes: number[] = [];
  let statsAt = 0;
  let probe = { n: 0, sum: 0, done: !!forced || frozen };
  const pace = pacer();

  // ---- Frame ----
  let last = performance.now();
  let raf = 0;
  let readyFrames = 0;
  let shownLevel = '';
  let visitedSaved = false;
  let autoAt = -1;
  let guideTried = false;
  const chip = targetChip();
  const hoverKey = frozen ? params.get('hover') : null;
  const chipText = (s: GSystem) =>
    s.ext && s.u ? `打开《${s.t}》· 外部译本` : s.f === F_RESOURCE ? `查看术语「${s.t}」` : s.f === F_UNSURVEYED ? `查看 未勘测 · ${s.t}` : `查看《${s.t}》`;
  exampleSystem = () => {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < N; i++) {
      const s = systems[i];
      if (s.f < 0 || s.ext || vis[i] < 0.6) continue;
      const d = Math.hypot(sx[i] - innerWidth * 0.55, sy[i] - innerHeight * 0.5);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best < 0 ? null : { x: sx[best], y: sy[best], r: 16 };
  };
  function frame(now: number) {
    raf = 0;
    if (!frozen && !pace(now)) return schedule();
    const dt = clamp((now - last) / 1000, 0, 0.1);
    last = now;
    if (!frozen) t += dt;

    // Opening.
    if (openU < 1 && !frozen) {
      openU = Math.min(1, openU + dt / OPEN_S);
    }
    if (openU >= 0.85 && body.dataset.phase !== 'live') {
      body.dataset.phase = 'live';
      if (!visitedSaved && !frozen) {
        save('galaxy-visited', '1');
        visitedSaved = true;
      }
    }

    // The first-visit guide, once the opening has settled; the replay waits for it.
    if (openU >= 1 && !frozen && !guideTried) {
      guideTried = true;
      guide.maybeStart();
    }
    // First visit: once the opening has settled, the expansion replay plays by itself.
    if (autoReplay && openU >= 1 && !frozen && !guide.active) {
      if (autoAt < 0) autoAt = t + (arrival ? 1.6 : 0.5);
      else if (t >= autoAt) {
        autoReplay = false;
        speed = 1;
        startReplay();
      }
    }

    // Replay.
    if (playing) {
      day += dt * daysPerSec();
      if (day >= data.span) {
        day = data.span;
        playing = false;
        ringTail = 2.5;
        paintPlay();
        if (following) {
          // Settle on today.
          following = false;
          Object.assign(goal, homeCam(), { yaw: goal.yaw });
          rate = 1.2;
        }
      }
      scrubSync();
    } else if (ringTail < 90 && ringTail > 0) ringTail -= dt;
    if (playing || ringTail > 0) {
      systems.forEach((s, i) => {
        if (s.f >= 0 && !crossed.has(i) && day >= s.d - GROW) {
          crossed.add(i);
          if (playing) {
            sound.chime(s.f, i);
            if (s.dt) addCaption(i, t);
          }
        }
      });
    }
    if (following && playing) {
      Object.assign(goal, followGoal(), { yaw: goal.yaw, tilt: goal.tilt });
      rate = 1.4;
    }
    paintResources();

    // Camera.
    const k = 1 - Math.exp(-dt * rate);
    if (!frozen) {
      cam.x += (goal.x - cam.x) * k;
      cam.y += (goal.y - cam.y) * k;
      cam.d = Math.exp(Math.log(cam.d) + (Math.log(goal.d) - Math.log(cam.d)) * k);
      cam.yaw += (goal.yaw - cam.yaw) * k;
      cam.tilt += (goal.tilt - cam.tilt) * k;
      if (!pointers.size) drift += dt * 0.012 * (cam.d > 0.3 ? 1 : 0.4);
      const lg = lensGoal();
      const kl = 1 - Math.exp(-dt * 4);
      lens[0] += (lg[0] - lens[0]) * kl;
      lens[1] += (lg[1] - lens[1]) * kl;
    } else {
      drift = 0.15;
      [lens[0], lens[1]] = lensGoal();
    }
    const e = smooth(0, 0.55, openU);
    const base = { ...cam };
    if (openU < 1) {
      cam.d = base.d * (1 + 0.9 * (1 - e) * (1 - e));
      cam.yaw = base.yaw + (1 - e) * 0.7;
    }
    updateCamera();
    Object.assign(cam, base);
    const level = levelOf(cam.d);
    if (level !== shownLevel) {
      shownLevel = level;
      body.dataset.level = level;
      $('gx-level').textContent = LEVEL_TEXT[level];
    }

    // Systems.
    const bloom = smooth(0.48, 0.85, openU);
    const sysZoom = smooth(0.3, 0.1, cam.d);
    const grow = 1 + 0.45 * smooth(1.8, 0.4, cam.d);
    const ringAge = (s: GSystem) => (day - (s.d - GROW)) / ((data.span + GROW) / REPLAY_S);
    let np = 0, nr = 0;
    const ring = (x: number, y: number, rad: number, w: number, c: number[], a: number, dash = 0) => {
      if (nr >= rings.length / 9 || a <= 0.003) return;
      rings.set([x, y, rad, w, c[0], c[1], c[2], a, dash], nr * 9);
      nr++;
    };
    const cssWorld = cam.d / (pxDev / dpr); // world units per CSS px at the target
    terrPx = 0.075 / cssWorld;
    for (let i = 0; i < N; i++) {
      const s = systems[i];
      const ig = ignite[i];
      const born = smooth(ig, ig + 0.08, openU);
      const c = s.f >= 0 ? colonised(s) : 1;
      let a = born * (s.f >= 0 ? 0.08 + 0.92 * c : s.f === F_RESOURCE ? 0.55 : 0.75);
      let flash = openU < 1 ? Math.exp(-Math.max(0, openU - ig) * 26) * born : 0;
      if (s.f >= 0 && ringTail > 0) {
        const age = ringAge(s);
        if (age >= 0 && age < 2.6) {
          flash = Math.max(flash, Math.exp(-age * 1.6));
          ring(s.x, s.y, 0.015 + age * 0.05, 1.4, rgb[i], (1 - age / 2.6) * 0.9);
          if (age > 0.25) ring(s.x, s.y, 0.01 + (age - 0.25) * 0.032, 1, rgb[i], (1 - age / 2.6) * 0.5);
        }
      }
      let size = baseSize[i] * grow;
      if (i === selected) size *= 1 + 2.2 * sysZoom;
      else if (sysZoom > 0 && s.f >= 0) size *= 1 + sysZoom * 0.8;
      if (i === hover) size *= 1.25;
      vis[i] = a;
      if (s.f === F_RESOURCE) a *= 0.7 + 0.3 * smooth(1.5, 0.4, cam.d);
      points.set([s.x, s.y, 0.004, size, rgb[i][0], rgb[i][1], rgb[i][2], a, 0, flash], np * 10);
      np++;
      const [px, py, w] = project(s.x, s.y);
      sx[i] = px;
      sy[i] = py;
      sw[i] = w;
    }
    // Hover (mouse only).
    hover = hoverKey ? systems.findIndex((s) => s.k === hoverKey) : mouse.x >= 0 && !drag && openU >= 1 ? pick(mouse.x, mouse.y, false) : -1;
    if (hover >= 0) chip.show(chipText(systems[hover]), sx[hover] + 6, sy[hover]);
    else chip.hide();
    canvas.style.cursor = hover >= 0 ? 'pointer' : drag ? 'grabbing' : 'grab';
    if (hover >= 0 && hover !== selected) ring(systems[hover].x, systems[hover].y, 13 * cssWorld, 1, rgb[hover], 0.6);
    // Selection reticle and the system view.
    let planetCount = 0;
    if (selected >= 0) {
      const s = systems[selected];
      const c = rgb[selected];
      ring(s.x, s.y, 20 * cssWorld, 1.3, c, 0.9);
      ring(s.x, s.y, 30 * cssWorld, 1, c, 0.55, 14);
      if (sysZoom > 0.01) {
        if (planetCache.i !== selected) planetCache = { i: selected, list: planetsOf(selected) };
        const [stx, sty] = project(s.x, s.y);
        for (const p of planetCache.list) {
          ring(s.x, s.y, p.a, 0.9, [0.6, 0.75, 1], 0.35 * sysZoom);
          const th = p.phase + t * p.speed;
          const x = s.x + Math.cos(th) * p.a, y = s.y + Math.sin(th) * p.a;
          const [ppx, ppy] = project(x, y, 0.004);
          const la = Math.atan2(-(sty - ppy), stx - ppx);
          points.set([x, y, 0.004, p.size, p.col[0], p.col[1], p.col[2], sysZoom, 1, la], (np + planetCount) * 10);
          planetCount++;
        }
      }
    }

    // Lanes.
    let nl = 0;
    const laneA = smooth(0.6, 0.9, openU);
    lanes.forEach(([ia, ib, kind], li) => {
      const A = systems[ia], B = systems[ib];
      const unsurveyed = A.f === F_UNSURVEYED || B.f === F_UNSURVEYED;
      let c: number[], al: number;
      if (kind === 2) {
        c = [0.4, 0.75, 1];
        al = 0.16 * colonised(A) * smooth(2.6, 0.8, cam.d);
      } else if (kind === 1) {
        c = [1, 0.86, 0.55];
        al = 0.6 * Math.min(colonised(A), colonised(B));
      } else if (unsurveyed) {
        c = [0.55, 0.6, 0.7];
        al = 0.22;
      } else {
        c = rgb[ia];
        al = 0.8 * Math.min(colonised(A), colonised(B));
      }
      al *= laneA;
      if (al < 0.004) return;
      const len = Math.hypot(B.x - A.x, B.y - A.y) * 5;
      const seed = (li * 0.618) % 1;
      laneBuf.set([A.x, A.y, 0, seed, c[0], c[1], c[2], al, B.x, B.y, len, seed, c[0], c[1], c[2], al], nl * 16);
      nl++;
    });

    // Territory splats (only when something changed).
    const key = `${day.toFixed(4)}|${bloom.toFixed(3)}`;
    const fieldDirty = key !== fieldKey;
    let ns = 0;
    if (fieldDirty) {
      fieldKey = key;
      const splat = (x: number, y: number, sig: number, str: number, f: number) => {
        if (str <= 0.002 || ns >= splats.length / 5) return;
        splats.set([x, y, sig, str, f], ns * 5);
        ns++;
      };
      // Every system holds at least a minimum radius of influence…
      for (const s of systems) {
        if (s.f < 0) continue;
        const sig = factions[s.f].foreign ? 0.08 : s.i >= 3 ? 0.092 : 0.08;
        splat(s.x, s.y, sig, 0.5 * colonised(s) * bloom, s.f);
      }
      // …and a soft claim along its arm, strongest near its real systems.
      for (const c of claims) {
        let w = 0;
        for (const [i, k] of c.src) w = Math.max(w, colonised(systems[i]) * k);
        splat(c.x, c.y, 0.068, 0.068 * w * bloom, c.f);
      }
      for (const [ia, ib, kind] of lanes) {
        const A = systems[ia], B = systems[ib];
        if (kind === 2 || A.f < 0 || A.f !== B.f) continue;
        const str = 0.42 * Math.min(colonised(A), colonised(B)) * bloom;
        const len = Math.hypot(B.x - A.x, B.y - A.y);
        const n = Math.ceil(len / 0.022);
        for (let j = 1; j < n; j++) splat(A.x + ((B.x - A.x) * j) / n, A.y + ((B.y - A.y) * j) / n, 0.036, str, A.f);
      }
    }

    const fr: Frame = {
      vp,
      px: pxDev,
      dpr,
      time: t,
      open: e,
      fill: 1,
      border: smooth(0.58, 0.95, openU),
      grid: smooth(0.4, 0.9, openU) * (0.6 + 0.4 * smooth(2.5, 0.8, cam.d)),
      fieldDirty: fieldDirty || dirty,
      splats,
      splatCount: ns,
      lanes: laneBuf,
      laneVerts: nl * 2,
      rings,
      ringCount: nr,
      points,
      starCount: np,
      planetCount,
    };
    if (dirty && !fieldDirty) {
      // Field textures survive; nothing to redo.
      fr.fieldDirty = false;
    }
    dirty = false;
    r.render(fr);
    paintLabels(level);
    if (caps.length) paintCaptions();

    // Stats and the tier probe.
    frameTimes.push(dt * 1000);
    if (frameTimes.length > 120) frameTimes.shift();
    if (!probe.done && openU >= 1 && !pace.idle) {
      probe.n++;
      probe.sum += dt;
      if (probe.n === 90) {
        probe.done = true;
        const avg = probe.sum / probe.n;
        const next: Tier | null = avg > 0.034 && tier === 'medium' ? 'low' : null;
        if (next) {
          tier = next;
          save('tier', next);
          resize();
          loadDust();
        }
      }
    }
    if (statsOn && now - statsAt > 250) {
      statsAt = now;
      const sorted = [...frameTimes].sort((a, b) => a - b);
      const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
      const avg = frameTimes.reduce((a, b) => a + b, 0) / Math.max(1, frameTimes.length);
      statsEl.textContent = `FPS   ${(1000 / Math.max(1, avg)).toFixed(0)}\np95   ${p95.toFixed(1)} ms\nTIER  ${tier}\nDRAW  ${r.draws}\nDUST  ${set().dust}\nSYS   ${N}`;
    }

    if (frozen) {
      readyFrames++;
      if (readyFrames >= 3) {
        guide.maybeStart();
        body.dataset.ready = '1';
        return;
      }
    } else if (readyFrames++ === 1) {
      body.dataset.ready = '1';
      void arrival?.play();
    }
    schedule();
  }
  function schedule() {
    if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      last = performance.now();
      schedule();
    }
  });
  schedule();
}
