// /lab/stars/ entry: runs the opening (or the hyperspace arrival), then the chapter constellation
// with the arrival moment, hover, focus, shooting stars and the press-and-hold light. Lazy-loads the
// WebGL sky; falls back to the 2D map when it cannot run.

import { coach, mountHelp, targetChip } from '../ui/coach.ts';
import { hasWebGL2, pickTier, savedTier } from '../tier.ts';
import { load, save } from '../store.ts';
import { decode } from './decode.ts';
import { at, clamp, dirFrom, PITCH_C, raDec, smooth, T, YAW_C } from './director.ts';
import type { V3 } from './director.ts';
import { RIVER_PX, RIVER_STEP, river, spiral, wantsRiver } from './layout.ts';
import type { Layout } from './layout.ts';
import { chapterStars, chLabel, readSet } from './progress.ts';
import type { Sky, View } from './sky.ts';
import * as sound from './sound.ts';
import type { ChapterStar, StarsData, Tier } from './types.ts';
import { arrivedByWarp } from './warp-in.ts';
import { pacer } from '../pace.ts';

const $ = (id: string) => document.getElementById(id)!;
const body = document.body;
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const frozen = !!shot;
const data: StarsData = JSON.parse($('st-data').textContent!);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const staticMode = params.has('static') || shot === 'static' || (!frozen && reduced) || !hasWebGL2();
const warpIn = shot === 'warp' || (!frozen && arrivedByWarp());
const returning = !frozen && !warpIn && load('stars-visited') === '1';
const forced = params.get('tier') as Tier | null;
let tier: Tier = forced && ['low', 'medium'].includes(forced) ? forced : frozen ? 'low' : pickTier();

const workKey = params.get('work') ?? data.fallback;
const work = data.works.find((w) => w.key === workKey || w.spoiler === workKey) ?? data.works.find((w) => w.key === data.fallback) ?? data.works[0];
const done = readSet(work, params.get('progress') === 'demo');
const stars: ChapterStar[] = chapterStars(work, done);
const nextIdx = stars.findIndex((s) => s.state === 3);
if (frozen) body.classList.add('is-frozen');
const aspect = () => innerWidth / Math.max(1, innerHeight);
const lastRead = stars.reduce((m, s, i) => (s.state === 2 ? i : m), -1);
let layout: Layout = makeLayout();
function makeLayout() {
  return wantsRiver(innerWidth, innerHeight) ? river(stars.length) : spiral(stars.length, aspect());
}
const isRiver = () => layout.kind === 'river';
const riverEnd = () => layout.pts[layout.pts.length - 1][1];

/** Vertical half-FOV tangent that frames the whole spiral, or spaces the river for tapping. */
function frameTan() {
  if (layout.kind === 'river') return (Math.max(400, innerHeight) * RIVER_STEP) / (2 * RIVER_PX);
  const mx = Math.max(...layout.pts.map((p) => Math.abs(p[0])), 0.2);
  const my = Math.max(...layout.pts.map((p) => Math.abs(p[1])), 0.2);
  // Short screens (phones in landscape) leave room for the HUD above and below.
  return Math.max(my * (innerHeight < 520 ? 1.65 : 1.3), (mx * 1.22) / aspect());
}

// ---- HUD --------------------------------------------------------------------------
$('hud-work').textContent = work.title;
$('hud-work-en').textContent = work.titleEn || work.key.toUpperCase();
$('hud-read').textContent = `${String(done.size).padStart(String(work.total).length, '0')} / ${work.total}`;
$('hud-next').textContent = nextIdx >= 0 ? chLabel(nextIdx + 1) : '—';
($('st-fiction') as HTMLAnchorElement).href = work.url;

const soundBtn = $('st-sound');
function paintSound() {
  const on = !sound.isMuted() && sound.unlocked();
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.textContent = on ? '声音 开' : '声音 关';
}
soundBtn.addEventListener('click', () => {
  if (!sound.unlocked()) {
    sound.unlock();
    if (sound.isMuted()) sound.setMuted(false);
  } else sound.setMuted(!sound.isMuted());
  setTimeout(paintSound, 60);
});
sound.onMute(paintSound);
paintSound();
const firstGesture = () => {
  sound.unlock();
  setTimeout(paintSound, 60);
};
document.addEventListener('pointerdown', firstGesture, { once: true });
document.addEventListener('keydown', firstGesture, { once: true });

// Gesture row: verbs first, and only what works on this device.
const coarse = matchMedia('(pointer: coarse)').matches;
function setHint(items: [string, string][]) {
  $('st-hint').innerHTML = items.map(([verb, what]) => `<span><b>${verb}</b>${what}</span>`).join('');
}
setHint(coarse ? [['拖动', '环视'], ['轻点', '星辰 查看章节'], ['长按', '发光']] : [['拖动', '环视'], ['滚轮', '上下'], ['点击', '星辰 查看章节'], ['长按', '发光']]);

function setCoord(d: V3) {
  const [ra, dec] = raDec(d);
  const h = Math.floor(ra), m = Math.floor((ra - h) * 60), s = Math.floor(((ra - h) * 60 - m) * 60);
  const ad = Math.abs(dec), dd = Math.floor(ad), dm = Math.floor((ad - dd) * 60);
  $('hud-ra').textContent = `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  $('hud-dec').textContent = `${dec < 0 ? '−' : '+'}${String(dd).padStart(2, '0')}° ${String(dm).padStart(2, '0')}′`;
}

// ---- Card ---------------------------------------------------------------------------
const card = $('st-card');
const STATUS = ['本站尚未收录 · NOT YET ON SITE', '未读 · UNREAD', '已读 · READ', '下一站 · NEXT STOP'];
let selected = -1;
function showCard(i: number) {
  const s = stars[i];
  selected = i;
  $('card-ch').textContent = chLabel(s.n);
  $('card-of').textContent = `/ ${work.total}`;
  const title = s.title ?? '（本站尚未收录）';
  $('card-title').textContent = title;
  card.dataset.missing = s.title ? '0' : '1';
  $('card-status').textContent = STATUS[s.state];
  card.dataset.state = String(s.state);
  const go = $('card-go') as HTMLAnchorElement;
  go.hidden = !s.url;
  if (s.url) go.href = s.url;
  $('card-work').textContent = work.title;
  card.hidden = false;
  requestAnimationFrame(() => card.classList.add('is-open'));
}
function hideCard() {
  selected = -1;
  card.classList.remove('is-open');
  card.hidden = true;
}
$('card-close').addEventListener('click', () => {
  hideCard();
  onDeselect?.();
});
$('card-prev').addEventListener('click', () => pick?.(Math.max(0, selected - 1)));
$('card-next').addEventListener('click', () => pick?.(Math.min(stars.length - 1, selected + 1)));
let pick: ((i: number) => void) | null = null;
let onDeselect: (() => void) | null = null;
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && selected >= 0) {
    hideCard();
    onDeselect?.();
  }
  if (selected >= 0 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) pick?.(clamp(selected + (e.key === 'ArrowRight' ? 1 : -1), 0, stars.length - 1));
});

// ---- Labels ------------------------------------------------------------------------------
const nextTag = $('st-next');
const chip = targetChip();
/** Hover chip: the verb and the chapter, e.g. 查看 第 8 章《title》. */
function chipText(i: number) {
  const s = stars[i];
  return `查看 第 ${s.n} 章` + (s.title && s.state >= 1 ? `《${s.title}》` : '');
}
/** Screen position of star i (set once a sky or the static map exists). */
let starPoint: (i: number) => [number, number] | null = () => null;

// ---- First-visit guide ---------------------------------------------------------------------
const guide = coach('stars', [
  { title: '这是一片小说的星空', body: `每一颗星是《${work.title}》的一章。亮起的星是你读过的章节，暗的星还没有读。` },
  {
    target: () => {
      const p = starPoint(Math.max(0, nextIdx));
      return p && { x: p[0], y: p[1], r: 18 };
    },
    title: '拖动环视，点星打开章节',
    body: coarse ? '拖动屏幕环视星空，轻点一颗星，打开它的章节卡片。' : '按住拖动环视星空，点击一颗星，打开它的章节卡片。',
  },
  { target: '#st-nav', title: '页面控制', body: '左上角可以回到实验室、前往小说栏目，也可以开关声音。' },
  { target: '.ui-help', title: '接下来去哪', body: '「下一站」标出下一章该读哪一章：点它，再点「开始阅读」就能接着读。「小说 →」进入完整栏目。这个 ? 随时重新打开这份说明。' },
], { chrome: ['.st-hud-top', '.st-hud-bottom'], toggleIn: '#st-nav' });
mountHelp(() => guide.start());

function place(el: HTMLElement, p: [number, number] | null) {
  if (!p) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px)`;
}

const lineEl = $('st-line');
const LIGHT_LINE = '人类的光，终将照进群星。';
let lineTimer = 0;
function sayLine(text: string, cls: string, ms: number, hold = 6000) {
  clearTimeout(lineTimer);
  lineEl.className = 'st-line is-on ' + cls;
  void decode(lineEl, text, ms);
  lineTimer = window.setTimeout(() => lineEl.classList.remove('is-on'), hold);
}

// River chapter ticks: CH-010, CH-020 … beside the stream.
const ticks: HTMLElement[] = [];
for (let n = 10; n <= stars.length; n += 10) {
  const el = document.createElement('p');
  el.className = 'st-tick';
  el.textContent = String(n).padStart(3, '0');
  el.hidden = true;
  $('st-next').before(el);
  ticks.push(el);
}

// ---- Static fallback -----------------------------------------------------------------------
async function runStatic() {
  body.dataset.mode = 'static';
  body.dataset.phase = 'explore';
  setHint([['点击', '星辰 查看章节']]);
  const { drawStatic } = await import('./static2d.ts');
  const host = $('st-static');
  const paint = () => {
    host.replaceChildren();
    const view = drawStatic(host, spiral(stars.length, aspect()), stars, (i) => showCard(i));
    starPoint = (i) => view.at(i);
    if (nextIdx >= 0) {
      nextTag.innerHTML = `<b>下一站</b><span>${chLabel(nextIdx + 1)}</span>`;
      place(nextTag, view.at(nextIdx));
    }
  };
  paint();
  if (!shot) guide.maybeStart();
  let raf = 0;
  addEventListener('resize', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(paint);
  });
  pick = (i) => showCard(i);
  setCoord(dirFrom(YAW_C, PITCH_C));
  if (shot) {
    if (params.get('ch')) showCard(clamp(Number(params.get('ch')) - 1, 0, stars.length - 1));
    await new Promise((r) => requestAnimationFrame(r));
    guide.maybeStart();
    body.dataset.ready = '1';
  }
}

// ---- 3D --------------------------------------------------------------------------------------
const WARP = { stop: 1.4, settle: 1.9, end: 2.5 };

async function run3d() {
  body.dataset.mode = '3d';
  let tanC = frameTan();
  let sky: Sky;
  try {
    const mod = await import('./sky.ts');
    sky = await mod.createSky({
      host: $('st-world'),
      tier,
      frozen,
      layout,
      chapters: stars,
      centre: { yaw: YAW_C, pitch: PITCH_C },
      onProgress: (p) => $('st-load').style.setProperty('--p', String(p)),
    });
  } catch (err) {
    console.warn('[stars] WebGL unavailable, using 2D', err);
    $('st-world').querySelector('canvas')?.remove();
    return runStatic();
  }
  body.classList.add('is-loaded');
  starPoint = (i) => sky.project(sky.dirs[i]);

  const view: View = {
    yaw: 0, pitch: 0, alt: 1e-5, tanY: 0.6, ground: 1, hills: 1, exposure: 0, reveal: 0,
    hold: 0, holdAt: [innerWidth / 2, innerHeight / 2], hover: -1, sel: -1, time: 0, fade: 1,
    lit: -1, warp: [0, 0, 0, 0], meteor: null,
  };

  // Explore-mode camera: base + drag offset, or a focused star.
  const base = () => (isRiver() ? { yaw: YAW_C, pitch: layout.pts[Math.max(0, nextIdx)][1], tan: tanC } : { yaw: YAW_C, pitch: PITCH_C, tan: tanC });
  const camNow = base();
  const camTo = base();
  const dirAngles = (d: V3) => ({ yaw: Math.atan2(d[0], -d[2]), pitch: Math.asin(d[1]) });
  let vel = 0; // river fling, rad/s

  /** Point the camera at star i; `k` < 1 keeps part of the spiral centred (the arrival glide). */
  function aimAt(i: number, card: boolean, k = 1, zoom = 0.6) {
    if (isRiver()) {
      camTo.yaw = YAW_C;
      camTo.pitch = layout.pts[i][1] - (card ? Math.atan(0.3 * tanC) : 0);
      camTo.tan = tanC;
      return;
    }
    const a = dirAngles(sky.dirs[i]);
    const tan = card ? Math.min(tanC * zoom, 0.42) : tanC * zoom;
    const portrait = aspect() < 0.9;
    const tanX = tan * aspect();
    camTo.tan = tan;
    camTo.yaw = YAW_C + (a.yaw + (card && !portrait ? Math.atan(0.32 * tanX) / Math.cos(a.pitch) : 0) - YAW_C) * k;
    camTo.pitch = PITCH_C + (a.pitch - (card && portrait ? Math.atan(0.34 * tan) : 0) - PITCH_C) * k;
  }
  function unfocus() {
    if (!isRiver()) camTo.tan = tanC;
  }
  pick = (i) => {
    view.sel = i;
    vel = 0;
    aimAt(i, true);
    showCard(i);
    chip.hide();
    sound.chime(1.5 - (i / stars.length) * 0.75);
  };
  onDeselect = () => {
    view.sel = -1;
    unfocus();
  };

  // Resize and rotation: re-fit the spiral, or switch between spiral and river.
  function refit() {
    sky.resize();
    const was = layout.kind;
    layout = makeLayout();
    sky.setLayout(layout);
    tanC = frameTan();
    if (phase !== 'explore') return;
    const b = base();
    if (view.sel >= 0) aimAt(view.sel, true);
    else if (was !== layout.kind || !isRiver()) Object.assign(camTo, b);
    else camTo.tan = tanC;
    if (was !== layout.kind) Object.assign(camNow, camTo);
  }

  // ---- Timeline ----
  let nextMeteor = Infinity;
  let meteorAt = 0, meteorDur = 1;
  let t = returning || warpIn ? T.end : 0;
  let jumpedAt = returning ? 0 : -1; // clock time of a skip / return, for the reveal
  let clock = 0;
  let phase: 'intro' | 'warp' | 'explore' = warpIn ? 'warp' : returning ? 'explore' : 'intro';
  const fired = new Set<string>();
  let fadeT = returning ? 0 : 1;
  let warpT = 0;
  body.dataset.phase = phase;
  if (returning) enterExplore();

  function enterExplore() {
    phase = 'explore';
    body.dataset.phase = 'explore';
    save('stars-visited', '1');
    sound.setBed('space');
    Object.assign(camNow, { yaw: YAW_C, pitch: PITCH_C, tan: tanC });
    Object.assign(camTo, camNow);
    nextMeteor = clock + 14 + Math.random() * 12;
  }

  function skip() {
    if (phase !== 'intro') return;
    sound.unlock();
    fadeT = 0;
    t = T.end;
    jumpedAt = clock;
    lineEl.classList.remove('is-on');
    enterExplore();
  }
  $('st-skip').addEventListener('click', skip);
  $('st-replay').addEventListener('click', () => {
    save('stars-visited', '0');
    location.reload();
  });

  // ---- Arrival: the read path lights up chapter by chapter, then the camera settles on 下一站 ----
  const litTo = Math.max(lastRead + 1, nextIdx, 0);
  const litDur = clamp(litTo * 0.06, 0.4, 2.2);
  let arriveAt = -1;
  let litNotes = 0;
  const noteEvery = Math.max(1, Math.ceil(litTo / 16));
  function arrival() {
    if (arriveAt < 0) return;
    const u = (clock - arriveAt) / litDur;
    const prev = view.lit;
    view.lit = u >= 1 ? 1e4 : -0.5 + (litTo + 0.5) * u;
    // A rising note each time the light reaches a read chapter (thinned on long paths).
    for (let i = Math.max(0, Math.ceil(prev)); i <= Math.min(litTo - 1, Math.floor(view.lit)); i++) {
      if (stars[i].state === 2 && i % noteEvery === 0) sound.pluck(litNotes++, 0.8);
    }
    if (u >= 1 && !fired.has('lit')) {
      fired.add('lit');
      if (nextIdx >= 0) {
        sound.pluck(litNotes + 2, 1.3);
        if (view.sel < 0 && !down?.moved) aimAt(nextIdx, false, isRiver() ? 1 : 0.8, 0.8);
        setTimeout(() => sayLine(`下一站：第 ${stars[nextIdx].n} 章`, 'is-next', 1100, 5200), 700);
      }
      arriveAt = -1;
      // Start the guide once the camera has settled, so its spotlight lands on the star.
      setTimeout(() => guide.maybeStart(), 2200);
    }
  }

  // ---- Shooting stars: rare, one every 20–40 s ----
  function camBasis(): [V3, V3, V3] {
    const f = dirFrom(view.yaw, view.pitch);
    const r: V3 = [Math.cos(view.yaw), 0, Math.sin(view.yaw)];
    return [f, r, [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]];
  }
  function unproject(x: number, y: number): V3 {
    const [f, r, u] = camBasis();
    const tx = x * view.tanY * aspect(), ty = y * view.tanY;
    return [0, 1, 2].map((j) => f[j] + r[j] * tx + u[j] * ty) as V3;
  }
  function meteors() {
    if (phase !== 'explore' || view.hold > 0.1) return;
    if (clock >= nextMeteor) {
      const x = (Math.random() * 2 - 1) * 0.75, y = 0.1 + Math.random() * 0.75;
      const th = -Math.PI / 2 + (Math.random() - 0.5) * 1.8;
      const L = 0.3 + Math.random() * 0.25;
      view.meteor = { a: unproject(x, y), b: unproject(x + Math.cos(th) * L / aspect() * 1.6, y + Math.sin(th) * L), u: 0, i: 0 };
      meteorAt = clock;
      meteorDur = 0.55 + Math.random() * 0.4;
      nextMeteor = clock + 20 + Math.random() * 20;
    }
    const m = view.meteor;
    if (!m) return;
    const u = (clock - meteorAt) / meteorDur;
    if (u > 1.4) view.meteor = null;
    else {
      m.u = Math.min(1, u);
      m.i = 0.9 * smooth(0, 0.12, u) * (1 - smooth(0.55, 1.4, u));
    }
  }

  // ---- Pointer: hover, click, drag (river: pan with fling), press-and-hold ----
  const world = $('st-world');
  let down: { x: number; y: number; id: number; moved: boolean; yaw: number; pitch: number; ly: number; lt: number } | null = null;
  let holdTimer = 0;
  let holding = false;
  let choir: ReturnType<typeof sound.choir> = null;
  let lineShown = false;

  function nearest(x: number, y: number, radius: number) {
    let best = -1, bd = radius * radius;
    if (view.reveal < 0.5) return -1;
    sky.dirs.forEach((d, i) => {
      const p = sky.project(d);
      if (!p) return;
      const dd = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    });
    return best;
  }
  function startHold() {
    if (!down || down.moved) return;
    holding = true;
    body.classList.add('is-holding');
    choir = sound.choir();
  }
  function endHold() {
    if (!holding) return;
    holding = false;
    body.classList.remove('is-holding');
    choir?.release();
    choir = null;
    if (!lineShown && view.hold > 0.35) {
      lineShown = true;
      sayLine(LIGHT_LINE, 'is-light', 1600, 7000);
    }
  }
  const pitchRange = (): [number, number] => (isRiver() ? [layout.pts[0][1] - 0.12, riverEnd() + 0.12] : [0.1, 1.15]);
  world.addEventListener('pointerdown', (e) => {
    if (phase !== 'explore' || e.button > 0) return;
    world.setPointerCapture(e.pointerId);
    down = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, yaw: camTo.yaw, pitch: camTo.pitch, ly: e.clientY, lt: performance.now() };
    vel = 0;
    view.holdAt = [e.clientX, e.clientY];
    clearTimeout(holdTimer);
    holdTimer = window.setTimeout(startHold, 280);
  });
  world.addEventListener('pointermove', (e) => {
    if (phase !== 'explore') return;
    if (down && e.pointerId === down.id) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.moved && dx * dx + dy * dy > 64 && !holding) {
        down.moved = true;
        chip.hide();
        clearTimeout(holdTimer);
      }
      if (holding) view.holdAt = [e.clientX, e.clientY];
      else if (down.moved) {
        const k = (2 * camNow.tan) / innerHeight;
        const [lo, hi] = pitchRange();
        if (!isRiver()) camTo.yaw = clamp(down.yaw - dx * k, YAW_C - 1.0, YAW_C + 1.0);
        camTo.pitch = clamp(down.pitch + dy * k, lo, hi);
        if (isRiver()) {
          // Follow the finger exactly; remember its speed for the fling.
          camNow.pitch = camTo.pitch;
          const now = performance.now(), ddt = Math.max(1, now - down.lt);
          vel = 0.6 * vel + 0.4 * (((e.clientY - down.ly) * k) / ddt) * 1000;
          down.ly = e.clientY;
          down.lt = now;
        }
      }
      return;
    }
    if (e.pointerType === 'mouse') {
      const i = nearest(e.clientX, e.clientY, 20);
      if (i !== view.hover) {
        view.hover = i;
        if (i >= 0) sound.tick();
        world.style.cursor = i >= 0 ? 'pointer' : '';
      }
      if (i >= 0 && i !== view.sel) chip.show(chipText(i), e.clientX, e.clientY);
      else chip.hide();
    }
  });
  world.addEventListener('pointerleave', () => chip.hide());
  const up = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    clearTimeout(holdTimer);
    const wasHolding = holding;
    endHold();
    if (!down.moved || performance.now() - down.lt > 90) vel = 0;
    if (!wasHolding && !down.moved) {
      const i = nearest(e.clientX, e.clientY, e.pointerType === 'mouse' ? 20 : isRiver() ? 26 : 30);
      if (i >= 0) pick!(i);
      else if (selected >= 0) {
        hideCard();
        onDeselect!();
      }
    }
    down = null;
  };
  world.addEventListener('pointerup', up);
  world.addEventListener('pointercancel', up);
  world.addEventListener('contextmenu', (e) => e.preventDefault());
  world.addEventListener(
    'wheel',
    (e) => {
      if (phase !== 'explore') return;
      e.preventDefault();
      const k = (2 * camNow.tan) / innerHeight;
      const [lo, hi] = pitchRange();
      camTo.pitch = clamp(camTo.pitch - e.deltaY * k * (isRiver() ? 1 : 0.5), lo, hi);
    },
    { passive: false },
  );

  // ---- Frame ----
  const frameTimes: number[] = [];
  let probe: number[] | null = !frozen && !forced && !savedTier() ? [] : null;
  const statsEl = params.has('stats') ? $('st-stats') : null;
  if (statsEl) statsEl.hidden = false;
  let lastStats = 0;

  /** Hyperspace state at time w (seconds since arrival). */
  function warpAt(w: number, pos: number) {
    const speed = w < WARP.stop ? 1 : Math.exp(-(w - WARP.stop) * 9);
    Object.assign(view, at(T.end, aspect(), tanC), {
      yaw: YAW_C, pitch: PITCH_C, tanY: tanC * (1 + 0.7 * speed), exposure: 1, reveal: 0,
      warp: [speed, Math.max(speed, 1 - smooth(WARP.stop, WARP.stop + 0.5, w)) * smooth(0, 0.3, w), pos, 1 - smooth(WARP.stop + 0.1, WARP.end - 0.1, w)],
    });
    view.fade = smooth(0, 0.25, w);
  }
  let warpPos = 0;

  function update(dt: number) {
    clock += dt;
    if (phase === 'warp') {
      warpT += dt;
      warpPos += dt * (0.25 + 1.6 * (warpT < WARP.stop ? 1 : Math.exp(-(warpT - WARP.stop) * 9)));
      warpAt(warpT, warpPos);
      if (warpT > WARP.stop && !fired.has('whoomp')) {
        fired.add('whoomp');
        sound.whoomp();
      }
      if (warpT >= WARP.settle) {
        jumpedAt = clock;
        enterExplore();
        view.warp = [0, 0, 0, 1 - smooth(WARP.stop + 0.1, WARP.end - 0.1, warpT)];
      }
      view.time = clock;
      return;
    }
    if (view.warp[3] > 0) {
      warpT += dt;
      view.warp[3] = 1 - smooth(WARP.stop + 0.1, WARP.end - 0.1, warpT);
      if (view.warp[3] <= 0) view.warp = [0, 0, 0, 0];
    }
    t += dt;
    if (phase === 'intro' && t >= T.end) enterExplore();
    fadeT = Math.min(1, fadeT + dt / 0.9);
    const sh = at(Math.min(t, T.end), aspect(), tanC);
    if (phase === 'intro') {
      Object.assign(view, sh);
    } else {
      if (isRiver() && !down) {
        // Fling, then ease back inside the river's ends.
        const [lo, hi] = pitchRange();
        camTo.pitch += vel * dt;
        vel *= Math.exp(-dt * 2.6);
        if (camTo.pitch < lo || camTo.pitch > hi) {
          camTo.pitch = clamp(camTo.pitch, lo, hi);
          vel = 0;
        }
      }
      const k = 1 - Math.exp(-dt * 3.2);
      camNow.yaw += (camTo.yaw - camNow.yaw) * k;
      camNow.pitch += (camTo.pitch - camNow.pitch) * (isRiver() && vel ? 1 : k);
      camNow.tan += (camTo.tan - camNow.tan) * k;
      Object.assign(view, sh, { yaw: camNow.yaw, pitch: camNow.pitch, tanY: camNow.tan });
      view.reveal = jumpedAt >= 0 ? smooth(0.2, 2.6, clock - jumpedAt) : smooth(T.turn + 1.1, T.reveal, t);
      if (view.reveal > 0.9 && arriveAt < 0 && !fired.has('arrive')) {
        fired.add('arrive');
        arriveAt = clock;
      }
      arrival();
      meteors();
    }
    view.fade = smooth(0, 1, fadeT);
    // Hold light: slow to build, quicker to fade.
    view.hold = holding ? Math.min(1, view.hold + dt / 2.4) : Math.max(0, view.hold - dt / 1.2);
    choir?.set(view.hold);
    view.time = clock;

    // Intro cues.
    if (phase === 'intro') {
      if (t > T.look && !fired.has('look')) {
        fired.add('look');
        lineEl.classList.add('is-on');
        void decode(lineEl, '抬头。', 900).then(() => (lineEl.innerHTML = '抬头。<small>LOOK UP</small>'));
        sound.setBed('ground');
      }
      if (t > T.tilt + 0.6 && !fired.has('lookoff')) {
        fired.add('lookoff');
        lineEl.classList.remove('is-on');
      }
      if (t > T.lift && !fired.has('lift')) {
        fired.add('lift');
        sound.whoosh(4.2);
        setTimeout(() => sound.setBed('space'), 1600);
      }
    }
    if (view.reveal > 0.05 && !fired.has('shimmer')) {
      fired.add('shimmer');
      sound.shimmer();
    }
  }

  function paintLabels() {
    const explore = phase === 'explore' && view.reveal > 0.9;
    if (explore && nextIdx >= 0 && view.lit >= nextIdx && view.hover !== nextIdx && view.sel < 0 && view.hold < 0.2) {
      nextTag.innerHTML = `<b>下一站</b><span>${chLabel(nextIdx + 1)}</span>`;
      place(nextTag, sky.project(sky.dirs[nextIdx]));
    } else nextTag.hidden = true;
    ticks.forEach((el, k) => {
      const i = (k + 1) * 10 - 1;
      place(el, explore && isRiver() && i !== nextIdx && i !== view.sel && view.hold < 0.2 ? sky.project(sky.dirs[i]) : null);
    });
  }

  function draw() {
    sky.render(view);
    paintLabels();
    setCoord(dirFrom(view.yaw, view.pitch));
  }

  if (frozen) {
    if (!['ground', 'tiltup', 'milkyway', 'limb', 'zenith', 'warp'].includes(shot!.replace(/^mobile-/, ''))) phase = 'explore';
    Object.assign(camNow, base());
    const focus = (i: number) => {
      pick!(i);
      Object.assign(camNow, camTo);
      Object.assign(view, { sel: i, yaw: camNow.yaw, pitch: camNow.pitch, tanY: camNow.tan });
    };
    return runShot(view, tanC, draw, focus, camNow, warpAt);
  }

  let last = performance.now();
  let paused = false;
  const pace = pacer();
  const loop = (now: number) => {
    if (paused) return;
    if (!pace(now)) return void requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    frameTimes.push(dt * 1000);
    if (frameTimes.length > 120) frameTimes.shift();
    if (probe && phase === 'explore' && !pace.idle) {
      probe.push(dt * 1000);
      if (probe.length >= 90) {
        const sorted = [...probe].sort((a, b) => a - b);
        const p95 = sorted[Math.floor(sorted.length * 0.95)];
        probe = null;
        if (p95 > 38 && tier !== 'low') {
          tier = 'low';
          sky.setTier(tier);
          probe = [];
        }
      }
    }
    if (statsEl && now - lastStats > 500) {
      lastStats = now;
      const sorted = [...frameTimes].sort((a, b) => a - b);
      const avg = frameTimes.reduce((s, x) => s + x, 0) / frameTimes.length;
      const st = sky.stats();
      statsEl.textContent = `FPS ${(1000 / avg).toFixed(0)}  P95 ${sorted[Math.floor(sorted.length * 0.95)].toFixed(1)}ms  TIER ${tier.toUpperCase()}  DRAWS ${st.draws}  STARS ${(st.stars / 1000).toFixed(0)}K`;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  document.addEventListener('visibilitychange', () => {
    paused = document.hidden;
    sound.suspend(document.hidden);
    if (!paused) {
      last = performance.now();
      requestAnimationFrame(loop);
    }
  });
  let raf = 0;
  addEventListener('resize', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(refit);
  });
}

// ---- Screenshot states -------------------------------------------------------------------
type Cam = { yaw: number; pitch: number; tan: number };
async function runShot(view: View, tanC: number, draw: () => void, focus: (i: number) => void, cam: Cam, warpAt: (w: number, pos: number) => void) {
  const name = shot!.replace(/^mobile-/, '');
  const times: Record<string, number> = { ground: 2.0, tiltup: 4.15, milkyway: 5.75, limb: 9.35, zenith: 5.75 };
  Object.assign(view, at(times[name] ?? T.reveal + 1, aspect(), tanC), { time: 3.0, fade: 1, lit: 1e4 });
  if (!(name in times)) Object.assign(view, { yaw: cam.yaw, pitch: cam.pitch, tanY: cam.tan });
  body.dataset.phase = name === 'warp' ? 'warp' : name in times ? 'intro' : 'explore';
  if (name === 'ground') {
    lineEl.innerHTML = '抬头。<small>LOOK UP</small>';
    lineEl.classList.add('is-on');
  }
  if (name === 'zenith') Object.assign(view, { yaw: 0.35, pitch: Math.PI / 2, tanY: 0.72 });
  if (name === 'warp') warpAt(0.9, 1.6);
  if (name === 'meteor') view.meteor = { a: dirFrom(cam.yaw - 0.32, cam.pitch + 0.3), b: dirFrom(cam.yaw - 0.12, cam.pitch + 0.08), u: 0.75, i: 0.9 };
  if (name === 'arrival') view.lit = Math.max(lastRead, nextIdx, 0) * 0.55 + 0.3;
  if (name === 'river') Object.assign(view, { pitch: layout.pts[clamp(nextIdx - 7, 0, stars.length - 1)][1] });
  if (name === 'focus') focus(clamp(Number(params.get('ch') ?? 8) - 1, 0, stars.length - 1));
  if (name === 'hold') {
    view.hold = 1;
    view.holdAt = [innerWidth * 0.5, innerHeight * 0.56];
    body.classList.add('is-holding');
    lineEl.textContent = LIGHT_LINE;
    lineEl.classList.add('is-on', 'is-light');
  }
  if (name === 'next' && nextIdx >= 0) {
    lineEl.textContent = `下一站：第 ${stars[nextIdx].n} 章`;
    lineEl.classList.add('is-on', 'is-next');
  }
  if (params.get('hover')) view.hover = Number(params.get('hover')) - 1;
  draw();
  const hp = view.hover >= 0 ? starPoint(view.hover) : null;
  if (hp) chip.show(chipText(view.hover), hp[0], hp[1]);
  await new Promise((r) => requestAnimationFrame(r));
  await new Promise((r) => requestAnimationFrame(r));
  guide.maybeStart();
  body.dataset.ready = '1';
}

if (staticMode) void runStatic();
else void run3d();
