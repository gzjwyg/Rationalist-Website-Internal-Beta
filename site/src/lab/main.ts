// /lab/ entry: runs the timeline void → calibration → authorisation → scene,
// lazy-loads the 3D module, and wires the HUD and panel to whichever view is active.

import type { LabData, Tier, View } from './types.ts';
import type { Scene3D } from './scene.ts';
import { glass, isMuted, level, startDrone, swell, tick, unlockAudio } from './audio.ts';
import { runCalibration } from './calib.ts';
import type { Reaction } from './calib.ts';
import { createStats, decode, initHolo } from './holo.ts';
import { createHud } from './hud.ts';
import { createPanel } from './panel.ts';
import { createRadar } from './radar.ts';
import { createStatic } from './static2d.ts';
import { load, save, visitorCode } from './store.ts';
import { TIERS, guessTier, hasWebGL2, pickTier, savedTier } from './tier.ts';
import { initWarp } from './warp.ts';
import { coach, mountHelp, targetChip } from './ui/coach.ts';

const $ = (id: string) => document.getElementById(id)!;
const body = document.body;
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const frozen = !!shot;
const data: LabData = JSON.parse($('lab-data').textContent!);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const staticMode = params.has('static') || (!frozen && reduced) || !hasWebGL2();
// ?calibrate=1 replays the entry with a new calibration question, e.g. from /lab/pass/.
const returning = !frozen && load('visited') === '1' && !params.has('calibrate');
const tierParam = params.get('tier') as Tier | null;
const forcedTier = tierParam && TIERS.includes(tierParam) ? tierParam : null;
let tier: Tier | null = staticMode ? null : forcedTier ?? (frozen ? 'low' : pickTier());
const psizeParam = Number(params.get('psize')) || null;
const code = visitorCode(frozen);
const t0 = performance.now();

let view: View | null = null;
let scene3d: Scene3D | null = null;
const wait = (ms: number) => new Promise((r) => setTimeout(r, frozen ? 0 : ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
const setPhase = (p: string) => (body.dataset.phase = p);
if (frozen) body.classList.add('is-frozen');
if (returning) body.classList.add('is-returning');
if (staticMode) body.classList.add('no-particles');
initHolo(frozen);
const stats = params.has('stats') ? createStats() : null;

// ---- HUD, radar and panel ------------------------------------------------------------
const radar = createRadar($('lab-radar') as HTMLCanvasElement, data);
const panel = createPanel(
  data,
  (id) => view?.flyTo(id),
  () => view?.clearSelection(),
);
const hud = createHud({
  data,
  code,
  frozen,
  tier,
  getView: () => view,
  onTier(choice) {
    if (staticMode) {
      location.href = location.pathname;
      return;
    }
    tier = choice === 'auto' ? guessTier() : choice;
    view?.setTier?.(tier);
    hud.tier(tier, savedTier());
  },
  onReplay() {
    save('visited', '0');
    location.href = location.pathname;
  },
});
hud.tier(tier, savedTier());
// Lab modules leave by a warp jump (a crossfade on the low tier, with reduced motion or in 2D).
initWarp({
  nav: document.querySelector('.lab-modules')!,
  veil: $('lab-warp'),
  scene: () => (scene3d && tier !== 'low' && body.dataset.phase === 'scene' ? scene3d : null),
  reduced,
});

// HUD pieces the scene labels keep clear of.
const AVOID = '.lab-wordmark, .lab-readouts, .lab-modules, .lab-radar, .lab-search, .lab-tools, .lab-hint, .lab-panel.is-in';

// Gesture row: only what works on this device.
const touch = matchMedia('(pointer: coarse)').matches;
$('lab-hint').innerHTML = staticMode
  ? '<span>点击 节点 查看</span><span><kbd>/</kbd> 搜索概念</span>'
  : touch
    ? '<span>拖动 环视</span><span>轻点 节点 查看</span>'
    : '<span>拖动 环视</span><span>点击 节点 查看</span><span><kbd>/</kbd> 搜索概念</span>';

// Hovering a node names it, with the verb: 「▸ 查看「贝叶斯定理」」.
const chip = targetChip();
let hovered: number | null = null;
const pointerAt = { x: 0, y: 0 };
document.addEventListener('pointermove', (e) => {
  pointerAt.x = e.clientX;
  pointerAt.y = e.clientY;
  if (hovered !== null) chip.show(chipText(hovered), e.clientX, e.clientY);
});
const chipText = (i: number) => `查看「${data.nodes[i].zh}」`;
function onHover(i: number | null) {
  hovered = i;
  if (i === null || body.dataset.phase !== 'scene') return chip.hide();
  tick();
  chip.show(chipText(i), pointerAt.x, pointerAt.y);
}

// First-visit guide, once the map is on screen. The example node is the most central term.
const GUIDE_NODE = 'bayes-theorem';
const guide = coach('home', [
  { title: '概念星图', body: '每个光点是术语表里的一个概念，连线表示它们彼此相关；颜色相同的属于同一个领域。' },
  {
    target: () => {
      const p = scene3d?.screenOf(GUIDE_NODE);
      return p ? { x: p[0], y: p[1], r: 26 } : null;
    },
    title: '看看一个概念',
    body: touch ? '拖动画面环视。轻点一个光点，会打开它的解释和关联概念。' : '拖动画面环视。把鼠标移到光点上会显示名字，点击打开它的解释和关联概念。',
  },
  { target: '#lab-search', title: '直接搜索', body: '输入中文或英文（例如「贝叶斯」），回车就会飞到那个概念。' },
  { target: '.lab-modules', title: '去别的栏目', body: '这一列是全站的栏目入口，点击即可进入。带 EXP 的会跃迁到它的实验版页面。右上角的 ? 会再次打开这份说明。' },
], { chrome: ['#lab-hud'], toggleIn: '.lab-tools' });

function onSelect(i: number | null) {
  radar.select(i);
  if (i === null) panel.hide();
  else panel.show(i, frozen);
}

// ---- Void: boot log and progress -------------------------------------------------------
const logEl = $('lab-log');
const pctEl = $('lab-progress-text');
const stageEl = $('lab-progress-stage');
const barEl = $('lab-progress');
const logQueue: string[] = [];
let logBusy = false;
let shown = 0;

/** Types a boot-log line (instantly when frozen). Lines are real events, stamped with elapsed time. */
function log(text: string) {
  const stamp = ((performance.now() - t0) / 1000).toFixed(3).padStart(7, ' ');
  const line = `[${frozen ? '  0.000' : stamp}] ${text}`;
  if (frozen || reduced) {
    logEl.append(line + '\n');
    trimLog();
    return;
  }
  logQueue.push(line);
  if (!logBusy) void pump();
}
/** Keep the last lines only (fewer on phones, where lines wrap). */
function trimLog() {
  const max = innerWidth < 720 ? 7 : 14;
  while (logEl.childNodes.length > max) logEl.firstChild!.remove();
}
async function pump() {
  logBusy = true;
  while (logQueue.length) {
    const line = logQueue.shift()!;
    const node = document.createTextNode('');
    logEl.append(node);
    for (let i = 1; i <= line.length; i += 3) {
      node.textContent = line.slice(0, i);
      await frame();
    }
    node.textContent = line + '\n';
    trimLog();
  }
  logBusy = false;
}

function progress(p: number, stage: string) {
  shown = Math.max(shown, p);
  barEl.style.transform = `scaleX(${shown})`;
  pctEl.textContent = String(Math.round(shown * 100)).padStart(3, '0') + '%';
  stageEl.textContent = stage.split(' · ')[0];
  log(stage);
}

/** Loads the 3D chunk, logging each downloaded script file as it lands, then builds the scene. */
async function loadView(): Promise<View> {
  if (staticMode) {
    progress(1, '2D MODE · STATIC MAP');
    radar.update(0, 80, 0, true);
    return createStatic($('lab-static'), data, onSelect);
  }
  progress(0.04, `REQUEST 3D MODULE · TIER ${tier!.toUpperCase()}`);
  let observer: PerformanceObserver | null = null;
  try {
    let files = 0;
    observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries() as PerformanceResourceTiming[]) {
        if (!/\.js(\?|$)/.test(e.name)) continue;
        files++;
        const kb = ((e.encodedBodySize || e.transferSize) / 1024).toFixed(1);
        progress(Math.min(0.55, 0.04 + files * 0.18), `LOADED ${e.name.split('/').pop()} · ${kb}KB · ${Math.round(e.duration)}MS`);
      }
    });
    observer.observe({ type: 'resource' });
  } catch {
    /* PerformanceObserver unsupported: the bar jumps when the chunk resolves */
  }
  let s: Scene3D;
  try {
    const mod = await import('./scene.ts');
    observer?.disconnect();
    progress(0.58, 'MODULE LINKED');
    s = await mod.createScene({
      host: $('lab-world'),
      labels: $('lab-labels'),
      data,
      tier: tier!,
      frozen,
      autoTier: !frozen && !forcedTier && !savedTier(),
      psize: psizeParam ?? (frozen ? 96 : null),
      forceLens: shot === 'lens',
      stats,
      onProgress: progress,
      onHover,
      onSelect,
      onCamera(x, z, yaw, pitch) {
        hud.camera(x, z, yaw, pitch);
        radar.update(x, z, yaw, frozen);
      },
      onTier(t) {
        tier = t;
        hud.tier(t, savedTier());
        log(`FRAME PROBE · TIER → ${t.toUpperCase()}`);
      },
      pulse: level,
      avoid: () => (body.dataset.phase === 'scene' ? [...document.querySelectorAll(AVOID)] : []),
      ringsSvg: document.getElementById('lab-rings') as SVGSVGElement | null,
      onPulse: (v) => body.style.setProperty('--pulse', v.toFixed(3)),
    });
  } catch (err) {
    // Chunk failed to load or WebGL refused to start: same experience, 2D map.
    console.warn('[lab] 3D unavailable, using 2D map', err);
    observer?.disconnect();
    tier = null;
    hud.tier(null, null);
    body.classList.add('no-particles');
    $('lab-world').querySelector('canvas')?.remove();
    progress(1, '2D MODE · STATIC MAP');
    return createStatic($('lab-static'), data, onSelect);
  }
  if (!s.hasParticles) body.classList.add('no-particles');
  s.setHint(() => hud.hideHint());
  scene3d = s;
  return s;
}

// ---- Authorisation and the scene ---------------------------------------------------------
async function authorize(short: boolean) {
  setPhase('auth');
  $('lab-void').hidden = true;
  $('lab-calib').hidden = true;
  scene3d?.stage('auth');
  swell();
  // The emblem explodes into a shockwave ring…
  scene3d?.shock(short ? 500 : 750);
  await wait(short ? 200 : 450);
  // …the wordmark assembles from the particles, with the authorisation line decoding underneath.
  scene3d?.morph('word', short ? 0.9 : 1.5);
  $('lab-auth').hidden = false;
  await wait(short ? 300 : 700);
  void decode($('lab-auth-line'), $('lab-auth-line').dataset.text!, frozen, short ? 500 : 1200);
  await wait(short ? 700 : 1700);
  // A brief soft flash, then the wordmark disperses into the constellation as the camera dives.
  flash();
  await wait(220);
  scene3d?.morph('const', short ? 1.6 : 2.4);
  scene3d?.dive(short ? 2.2 : 3.6);
  body.classList.add('is-diving');
  await wait(short ? 900 : 1700);
  enterScene();
}

function flash() {
  scene3d?.flash();
  const f = $('lab-flash');
  f.classList.remove('is-on');
  void f.offsetWidth;
  f.classList.add('is-on');
  glass();
}

function enterScene() {
  setPhase('scene');
  $('lab-void').hidden = true;
  $('lab-calib').hidden = true;
  scene3d?.stage('scene');
  hud.show(frozen);
  save('visited', '1');
  if (!frozen && !isMuted()) startDrone();
  // The HUD slides in over a second; guide once it has settled.
  if (!frozen) setTimeout(() => guide.maybeStart(), 1300);
}
mountHelp(() => guide.start());

let skipped = false;
async function skip(loading: Promise<View>) {
  if (skipped) return;
  skipped = true;
  unlockAudio();
  stageEl.textContent = 'SKIPPING · WAITING FOR 3D';
  await loading;
  if (body.dataset.phase === 'scene') return;
  $('lab-auth').hidden = true;
  scene3d?.morph('const', 1.4);
  scene3d?.dive(1.8);
  enterScene();
}

async function run() {
  setPhase('void');
  await frame();
  await frame(); // the void has painted; only now fetch the 3D chunk
  log(`RW-LAB/2 · 理性文库 ARCHIVE TERMINAL · ${data.nodes.length} NODES · ${data.links.length / 3} LINKS`);
  log(`VISITOR ${code} · ${innerWidth}×${innerHeight}@${devicePixelRatio}x`);
  const loading = loadView().then((v) => (view = v));
  $('lab-skip').addEventListener('click', () => skip(loading));
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  document.addEventListener('visibilitychange', () => view?.pause?.(document.hidden));

  await Promise.all([wait(returning ? 300 : 1600), loading]);
  if (skipped) return;
  log('READY · AWAITING OPERATOR');

  if (!returning) {
    const enter = $('lab-enter') as HTMLButtonElement;
    enter.hidden = false;
    enter.focus({ preventScroll: true });
    await new Promise<void>((resolve) => {
      const go = () => {
        unlockAudio();
        glass();
        document.removeEventListener('keydown', onKey);
        resolve();
      };
      const onKey = (e: KeyboardEvent) => e.key === 'Enter' && (e.preventDefault(), go());
      enter.addEventListener('click', go, { once: true });
      document.addEventListener('keydown', onKey);
    });
    if (skipped) return;
    setPhase('calib');
    $('lab-void').hidden = true;
    scene3d?.stage('calib');
    await runCalibration(code, false, react);
    if (skipped) return;
  }
  await authorize(returning);
}

function react(r: Reaction) {
  scene3d?.react(r);
  if (r === 'wrong') body.classList.add('is-shaken');
}

// ---- Screenshot states: jump, freeze, flag ready ----------------------------------------
async function runShot(name: string) {
  const ready = async () => {
    await frame();
    await frame();
    guide.maybeStart();
    body.dataset.ready = '1';
  };
  setPhase('void');
  view = await loadView();
  const s = scene3d;
  if (name === 'void') {
    log('READY · AWAITING OPERATOR');
    $('lab-enter').hidden = false;
    s?.settle(3);
    return ready();
  }
  if (name === 'calib-result-good' || name === 'calib-result-wrong' || name === 'calib') {
    setPhase('calib');
    $('lab-void').hidden = true;
    s?.stage('calib');
    s?.settle(3);
    const preset = name === 'calib-result-good' ? { answer: false, conf: 85 } : name === 'calib' ? undefined : { answer: true, conf: 99 };
    void runCalibration(code, true, react, preset);
    s?.settle(name === 'calib-result-good' ? 0.6 : 1.8);
    return ready();
  }
  if (name === 'wordmark' || name === 'handoff') {
    setPhase('auth');
    $('lab-void').hidden = true;
    $('lab-auth').hidden = false;
    $('lab-auth-line').textContent = $('lab-auth-line').dataset.text!;
    s?.stage('auth');
    s?.morph('word', 1.5);
    s?.settle(3.5);
    if (name === 'handoff') {
      // Mid-dive: the SVG rings are half faded into the 3D rings they are drawn from.
      body.classList.add('is-diving');
      s?.morph('const', 2.4);
      s?.dive(3.6);
      s?.settle(Number(params.get('u') ?? 1.1));
    }
    return ready();
  }
  // Scene states.
  $('lab-void').hidden = true;
  s?.morph('const', 0.1);
  enterScene();
  s?.settle(8);
  const node = params.get('node') ?? 'bayes-theorem';
  if (name === 'focus' || name === 'mobile-focus' || name === 'select' || name === 'mobile-select') {
    view.flyTo(node);
    s?.settle(2.2);
    s?.ripple(0.9);
  }
  if (name === 'lens') s?.lensAt(0.5, 0.5, 1);
  // ?hover=<node id>: the label chip as it shows under the pointer.
  const hoverId = params.get('hover');
  const hp = hoverId ? s?.screenOf(hoverId) : null;
  if (hp) chip.show(chipText(data.nodes.findIndex((n) => n.id === hoverId)), hp[0], hp[1]);
  if (name === 'warp' && s) {
    // Frozen at the peak streaks, just before the bloom.
    body.classList.add('is-warping');
    document.querySelector('.lab-modules a[data-warp]')?.classList.add('is-target');
    s.warpAt(Number(params.get('u') ?? 0.9));
  }
  s?.render();
  return ready();
}

if (shot) void runShot(shot);
else void run();
