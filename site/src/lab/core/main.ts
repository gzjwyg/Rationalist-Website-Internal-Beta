// /lab/core/ entry: picks 3D or 2D, wires the chat to the view, runs the frame loop, the
// ?stats=1 overlay, the frame-time tier probe, and the deterministic ?shot= states.

import type { Tier } from '../types.ts';
import { TIERS, guessTier, hasWebGL2, savedTier } from '../tier.ts';
import { save } from '../store.ts';
import type { CoreData, CoreView } from './types.ts';
import { createChat } from './chat.ts';
import { createStatic } from './static2d.ts';
import { RECORDED } from './recorded.ts';
import { AskError, errorText, toEvents } from './api.ts';
import { isMuted, onMuteChange, setMuted, unlock } from './sound.ts';
import type { Core3D } from './scene.ts';
import { startArrival } from '../warp-arrive.ts';
import { coach, mountHelp, targetChip } from '../ui/coach.ts';
import { pacer } from '../pace.ts';

const $ = (id: string) => document.getElementById(id)!;
const body = document.body;
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const frozen = !!shot;
const data: CoreData = JSON.parse($('cr-data').textContent!);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const staticMode = params.has('static') || shot === 'static' || (!frozen && reduced) || !hasWebGL2();
const forced = params.get('tier') as Tier | null;
let tier: Tier | null = staticMode ? null : forced && TIERS.includes(forced) ? forced : frozen ? 'low' : (savedTier() ?? guessTier());
if (frozen) body.classList.add('is-frozen');
body.classList.toggle('is-static', staticMode);
// Arriving by warp from /lab/: the overlay covers the load and lifts once the core is drawn.
const arrival = startArrival({ label: '推理核心 · CORE', reduced, colors: ['#eef9ff', '#bdefff', '#5a6cff', '#ffb547'] });

// Until the 3D chunk arrives the chat talks to a silent stand-in, then replays its state.
const noop: CoreView = {
  setMode() {}, keystroke() {}, spark() {}, detach() {}, resolve() {}, clearSatellites() {}, setScope() {},
  setSpoiler() {}, setLayout() {}, highlight() {}, advance() {}, render() {}, resize() {},
};
let view: CoreView = noop;
let core3d: Core3D | null = null;

const chat = createChat({ data, frozen, getView: () => view });

// ---- HUD: sound, tier ---------------------------------------------------------------------
const sound = $('cr-sound');
const paintSound = (m: boolean) => {
  sound.setAttribute('aria-pressed', String(!m));
  sound.querySelector('b')!.textContent = m ? '关' : '开';
};
paintSound(isMuted());
onMuteChange(paintSound);
sound.addEventListener('click', () => {
  unlock();
  setMuted(!isMuted());
});
document.addEventListener('pointerdown', unlock, { once: true });
document.addEventListener('keydown', unlock, { once: true });

const tierEl = $('cr-tier');
function paintTier() {
  tierEl.textContent = tier ? tier.toUpperCase() : '2D';
  $('cr-tier-sel').querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tier === (tier ?? 'static'))));
}
$('cr-tier-sel').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tier]');
  if (!b) return;
  const t = b.dataset.tier!;
  if (t === 'static') return void (location.href = '?static=1');
  if (staticMode) {
    save('tier', t);
    return void (location.href = location.pathname);
  }
  tier = t as Tier;
  save('tier', t);
  core3d?.setTier(tier);
  probe = null;
  paintTier();
});
paintTier();

// ---- how to use: gesture row, satellite chip, first-visit guide ---------------------------------
const touch = matchMedia('(pointer: coarse)').matches;
$('cr-hint').innerHTML = touch
  ? '<span>点按 卫星 查看引文</span><span>拖动 进度 防剧透</span>'
  : '<span>输入问题 <kbd>⏎</kbd> 发送</span><span>点击 卫星 或 [1] 查看引文</span><span>拖动 阅读进度 防剧透</span>';

// Satellites are the clickable things around the core: name them on hover.
const chip = targetChip();
const satTitle = (sat: HTMLElement) => {
  const n = sat.dataset.n;
  const title = document.querySelector(`#cr-cite-${n} span`)?.textContent;
  return `查看引文 [${n}]${title ? `《${title}》` : ''}`;
};
$('cr-labels').addEventListener('pointerover', (e) => {
  const sat = (e.target as HTMLElement).closest<HTMLElement>('.cr-sat');
  if (!sat || e.pointerType !== 'mouse') return;
  // The satellite itself is a zero-size anchor; its name tag is the visible box.
  const r = (sat.querySelector('span') ?? sat).getBoundingClientRect();
  chip.show(satTitle(sat), r.right, r.top + r.height / 2);
});
$('cr-labels').addEventListener('pointerout', (e) => {
  const sat = (e.target as HTMLElement).closest('.cr-sat');
  if (sat && !sat.contains(e.relatedTarget as Node | null)) chip.hide();
});

const guide = coach('core', [
  { title: '推理核心', body: '这是问答栏目的实验入口。向核心提问，它会在本站译文、HPMOR 和术语表里找证据，再给出带引文的回答。' },
  { target: '#cr-form', title: '提问', body: '在这里输入问题，按回车或点「发送」。不知道问什么，就点上方的示例问题。' },
  { target: '#cr-scope', title: '范围与防剧透', body: '「范围」决定去哪里找证据。拖动「阅读进度」到你读到的 HPMOR 章节，回答不会透露之后的情节；包住核心的紫色外壳就是这条边界。' },
  { target: '#cr-real', title: '引文与去处', body: '回答出现后，核心周围的卫星和文中的 [1] 都是引文，点它们查看出处。想用正式版问答，点这里。' },
], { chrome: ['.cr-head', '.cr-readout', '.cr-suggest', '.cr-controls', '.cr-hint'], toggleIn: '.cr-tools' });
mountHelp(() => guide.start());

// ---- stats overlay -------------------------------------------------------------------------
const statsEl = params.has('stats') ? $('cr-stats') : null;
if (statsEl) statsEl.hidden = false;
const frameTimes: number[] = [];
let statsAt = 0;
function stats(dt: number, now: number) {
  if (!statsEl) return;
  frameTimes.push(dt * 1000);
  if (frameTimes.length > 120) frameTimes.shift();
  if (now - statsAt < 500) return;
  statsAt = now;
  const sorted = [...frameTimes].sort((a, b) => a - b);
  const avg = sorted.reduce((s, x) => s + x, 0) / sorted.length;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  statsEl.textContent = `FPS ${(1000 / avg).toFixed(0)}  P95 ${p95.toFixed(1)}ms  TIER ${(tier ?? '2d').toUpperCase()}  CALLS ${view.drawCalls?.() ?? 0}`;
}

// ---- frame loop ------------------------------------------------------------------------------
let probe: number[] | null = !frozen && !forced && !savedTier() ? [] : null;
let last = 0;
let running = false;
let rafId = 0;
const pace = pacer();
function frame(now: number) {
  rafId = requestAnimationFrame(frame);
  if (!pace(now)) return;
  const raw = last ? (now - last) / 1000 : 0.016;
  const dt = Math.min(0.1, raw);
  last = now;
  chat.step(dt);
  view.advance(dt);
  view.render();
  stats(raw, now);
  // Frame-time probe: if the first seconds run slow, step the tier down once per window.
  if (probe && tier && !pace.idle) {
    probe.push(dt);
    if (probe.length === 100) {
      const avg = probe.slice(20).reduce((s, x) => s + x, 0) / 80;
      probe = avg > 0.026 && tier !== 'low' ? [] : null;
      if (avg > 0.026 && tier !== 'low') {
        tier = TIERS[TIERS.indexOf(tier) + 1];
        core3d?.setTier(tier);
        paintTier();
      }
    }
  }
}
function start() {
  if (running || frozen) return;
  running = true;
  last = 0;
  rafId = requestAnimationFrame(frame);
}
function stop() {
  running = false;
  cancelAnimationFrame(rafId);
}
document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
addEventListener('resize', () => view.resize());

// ---- view ------------------------------------------------------------------------------------
async function loadView(): Promise<void> {
  const labels = $('cr-labels');
  if (staticMode) {
    view = createStatic({ host: $('cr-static'), labels, data, reduced: reduced || frozen, onSatellite: chat.satellite });
    chat.resync();
    return;
  }
  try {
    const { createCore } = await import('./scene.ts');
    core3d = await createCore({
      host: $('cr-world'),
      labels,
      data,
      tier: tier!,
      onSatellite: chat.satellite,
      onLock: chat.lock,
    });
    view = core3d;
  } catch (err) {
    console.warn('[core] 3D unavailable, using 2D', err);
    tier = null;
    paintTier();
    body.classList.add('is-static');
    view = createStatic({ host: $('cr-static'), labels, data, reduced, onSatellite: chat.satellite });
  }
  chat.resync();
}

// ---- screenshot states ---------------------------------------------------------------------
function simulate(seconds: number, dt = 1 / 30) {
  for (let t = 0; t < seconds; t += dt) {
    chat.step(dt);
    view.advance(dt);
  }
}

async function runShot(name: string) {
  await loadView();
  const rec = name === 'refused' ? RECORDED.refuse : RECORDED.map;
  chat.configure(rec.scope, rec.spoiler);
  simulate(2);
  if (name !== 'idle') {
    const q = name === 'error' ? 'AI 对齐问题到底难在哪里？' : rec.q;
    chat.begin(q);
    simulate(name === 'thinking' ? 1.6 : 0.6);
    if (name === 'error') {
      chat.fail(new AskError(errorText(503, null), 503));
      simulate(1.5);
    } else if (name !== 'thinking') {
      const events = toEvents(rec.res);
      const until = name === 'answering' ? Math.floor(events.length * 0.55) : events.length;
      for (const e of events.slice(0, until)) {
        chat.handle(e);
        simulate(0.04);
      }
      if (name === 'answering') {
        simulate(0.1);
        chat.reveal(0.85);
      } else {
        chat.settle();
        chat.reveal(1);
        simulate(4);
        if (name === 'quote') chat.openCard(Number(params.get('n') ?? 1));
      }
    }
  }
  guide.maybeStart();
  view.render();
  await new Promise((r) => requestAnimationFrame(r));
  view.render();
  await new Promise((r) => requestAnimationFrame(r));
  body.dataset.ready = '1';
}

if (shot) void runShot(shot === 'mobile-answered' || shot === 'static' ? 'answered' : shot === 'arrive' ? 'idle' : shot);
else
  void loadView().then(() => {
    start();
    if (arrival) requestAnimationFrame(() => requestAnimationFrame(() => void arrival.play().then(() => guide.maybeStart())));
    else guide.maybeStart();
  });
