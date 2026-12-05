// /lab/archive/ entry: picks 3D or 2D, wires the HUD (counter, filter rail, depth gauge, search,
// sound) and the card to the active view, and runs the ?shot= freeze states.

import type { ArchiveData, ArchiveItem } from './data.ts';
import type { ArchiveView } from './shared.ts';
import type { Helix } from './helix.ts';
import type { Tier } from '../types.ts';
import { glass, isMuted, onMuteChange, setMuted, shift, startDrone, stopDrone, tick, unlockAudio, wipe } from './audio.ts';
import { createCard } from './card.ts';
import { createStatic } from './static2d.ts';
import { createStats } from './stats.ts';
import { SLOTS, elevation } from './shared.ts';
import { hasWebGL2, pickTier, savedTier } from '../tier.ts';
import { load, save } from '../store.ts';
import { startArrival } from '../warp-arrive.ts';
import { coach, mountHelp } from '../ui/coach.ts';

const $ = (id: string) => document.getElementById(id)!;
const body = document.body;
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const frozen = !!shot;
const data: ArchiveData = JSON.parse($('ar-data').textContent!);
const items = data.items;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const staticMode = params.has('static') || shot === 'static' || (!frozen && reduced) || !hasWebGL2();
const forcedTier = params.get('tier') as Tier | null;
let tier: Tier | null = staticMode ? null : forcedTier ?? (frozen ? 'low' : pickTier());
const stats = params.has('stats') ? createStats() : null;
stats?.tier(tier);
// Arriving by warp from /lab/: no veil, no camera intro; the overlay covers the load.
const arrival = startArrival({ label: '档案馆 · ARCHIVE', reduced, colors: ['#eef8ff', '#a9e4f3', '#8fdcef', '#f5b400'] });
if (arrival) {
  $('ar-veil').style.transition = 'none';
  $('ar-veil').classList.add('is-gone');
}

let view: ArchiveView | null = null;
let helix: Helix | null = null;
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
if (frozen) body.classList.add('is-frozen');
body.classList.toggle('is-static', staticMode);

// ---- Number roller ------------------------------------------------------------------
function roller(el: HTMLElement, digits: number) {
  el.innerHTML = Array.from({ length: digits }, () => '<span><i>0</i><i>1</i><i>2</i><i>3</i><i>4</i><i>5</i><i>6</i><i>7</i><i>8</i><i>9</i></span>').join('');
  const cols = [...el.children] as HTMLElement[];
  return (n: number) => {
    const s = String(n).padStart(digits, '0');
    cols.forEach((c, i) => (c.style.transform = `translateY(calc(var(--rh) * ${-Number(s[i])}))`));
    el.setAttribute('aria-label', String(n));
  };
}
const setTotal = roller($('ar-total'), 2);
const setShown = roller($('ar-shown'), 2);
setTotal(items.length);
setShown(items.length);

// ---- Filter rail ---------------------------------------------------------------------
const chips = [...document.querySelectorAll<HTMLButtonElement>('[data-filter]')];
function matchesOf(filter: string): Set<string> | null {
  if (filter === 'all') return null;
  const [kind, value] = [filter.slice(0, filter.indexOf(':')), filter.slice(filter.indexOf(':') + 1)];
  return new Set(items.filter((it) => (kind === 'kind' ? it.kind === value : it.topics.includes(value))).map((it) => it.id));
}
function setFilter(filter: string, instant = false) {
  const ids = matchesOf(filter);
  chips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.filter === filter)));
  setShown(ids ? ids.size : items.length);
  view?.filter(ids, instant);
  if (!instant) shift();
}
chips.forEach((c) => c.addEventListener('click', () => {
  unlockAudio();
  setFilter(c.getAttribute('aria-pressed') === 'true' && c.dataset.filter !== 'all' ? 'all' : c.dataset.filter!);
}));

// ---- Depth gauge -----------------------------------------------------------------------
const gaugeMark = $('ar-gauge-mark');
const elevEl = $('ar-elev');
const slotEl = $('ar-slot');
const top = elevation(SLOTS - 1);
const gaugeItems = [...document.querySelectorAll<HTMLElement>('.ar-gauge-item')].map((el) => ({ el, at: parseFloat(el.style.top) }));
let lastH = -1;
function depth(h: number) {
  if (Math.abs(h - lastH) < 0.005) return;
  lastH = h;
  const e = elevation(h);
  const at = (1 - e / top) * 100;
  gaugeMark.style.top = `${at.toFixed(2)}%`;
  // The marker rides outside the bar; the label it is level with lights up instead of being covered.
  for (const g of gaugeItems) g.el.classList.toggle('is-here', Math.abs(g.at - at) < 1.2);
  elevEl.textContent = `${e < 0 ? '-' : '+'}${Math.abs(e).toFixed(1).padStart(5, '0')} m`;
  slotEl.textContent = `SLOT ${String(Math.round(Math.max(0, h))).padStart(2, '0')} / ${SLOTS}`;
}
document.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((b) =>
  b.addEventListener('click', () => {
    unlockAudio();
    view?.focus(b.dataset.goto!);
    tick(1.2);
  }),
);

$('ar-skip').addEventListener('click', () => helix?.skipIntro());

// ---- Search -----------------------------------------------------------------------------
function rank(q: string): ArchiveItem[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const score = (it: ArchiveItem) => {
    const zh = it.title.toLowerCase(), en = it.titleEn.toLowerCase(), code = it.code.toLowerCase();
    if (zh === s || en === s || code === s || it.id === s) return 100;
    if (zh.startsWith(s) || en.startsWith(s) || code.startsWith(s)) return 60;
    if (zh.includes(s) || en.includes(s) || code.includes(s)) return 40;
    if (it.topics.some((t) => t.toLowerCase().includes(s))) return 25;
    if ((it.summary + it.first + it.author + it.series).toLowerCase().includes(s)) return 10;
    return 0;
  };
  return items.map((it) => ({ it, sc: score(it) })).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).map((x) => x.it);
}
const input = $('ar-q') as HTMLInputElement;
const hits = $('ar-hits');
let results: ArchiveItem[] = [];
input.addEventListener('input', () => {
  results = rank(input.value);
  hits.replaceChildren(
    ...results.slice(0, 5).map((it) => {
      const li = document.createElement('li');
      li.innerHTML = '<button type="button"><b></b><span></span></button>';
      const b = li.firstElementChild as HTMLButtonElement;
      b.dataset.id = it.id;
      b.children[0].textContent = it.code;
      b.children[1].textContent = it.title;
      return li;
    }),
  );
  hits.hidden = !results.length;
  tick(1.5);
});
$('ar-search').addEventListener('submit', (e) => {
  e.preventDefault();
  if (results[0]) fly(results[0].id);
});
hits.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (b?.dataset.id) fly(b.dataset.id);
});
function fly(id: string) {
  hits.hidden = true;
  input.blur();
  unlockAudio();
  const active = chips.find((c) => c.getAttribute('aria-pressed') === 'true')?.dataset.filter ?? 'all';
  if (!matchesOf(active)?.has(id) && active !== 'all') setFilter('all');
  view?.focus(id);
  setTimeout(() => view?.open(id), staticMode ? 0 : 950);
}

// ---- Sound ------------------------------------------------------------------------------
const sound = $('ar-sound');
const paintSound = (m: boolean) => {
  sound.setAttribute('aria-pressed', String(!m));
  sound.querySelector('b')!.textContent = m ? '关' : '开';
};
paintSound(isMuted());
onMuteChange(paintSound);
sound.addEventListener('click', () => {
  unlockAudio();
  const m = !isMuted();
  setMuted(m);
  if (m) stopDrone();
  else startDrone();
});
document.addEventListener(
  'pointerdown',
  () => {
    unlockAudio();
    if (!isMuted() && !staticMode) setTimeout(startDrone, 50);
  },
  { once: true },
);

// ---- Gesture row and first-visit guide -----------------------------------------------------
const touch = matchMedia('(pointer: coarse)').matches;
const key = (k: string) => `<kbd>${k}</kbd>`;
$('ar-hint').innerHTML = touch
  ? staticMode
    ? '<span>上下滑动 <b>浏览</b></span><span>轻点 <b>进入阅读</b> 打开</span>'
    : '<span>上下拖动 <b>穿行</b></span><span>轻点 <b>档案</b> 打开</span>'
  : staticMode
    ? '<span>滚动 <b>浏览</b></span><span>点 <b>进入阅读</b> 打开</span>'
    : `<span>滚轮 / 拖动 <b>穿行</b></span><span>${key('↑')}${key('↓')} <b>选片</b></span><span>${key('←')}${key('→')} <b>换链</b></span><span>${key('/')} <b>检索</b></span><span>点击 <b>档案</b> 打开</span>`;
const rectOf = (sel: string) => {
  const r = document.querySelector(sel)?.getBoundingClientRect();
  return r && r.width ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
};
const guide = coach('archive', [
  {
    title: '这是档案馆',
    body: '文库里的每一篇文章、小说章节和播客，都是螺旋上的一张卡片。这是文库的实验入口，内容和文库完全一样。',
  },
  staticMode
    ? { target: () => rectOf('.ar-s-card'), title: '浏览与打开', body: '上下滚动浏览卡片，点卡片里的「进入阅读」打开那一篇。' }
    : {
        target: () => helix?.screenCircle() ?? null,
        title: '穿行与打开',
        body: touch
          ? '上下拖动，沿螺旋穿行；轻点一张卡片，查看它的摘要并进入阅读。'
          : '滚轮或按住拖动，沿螺旋穿行；点一张卡片，查看它的摘要并进入阅读。方向键也可以选片。',
      },
  {
    target: '.ar-rail',
    title: '筛选与检索',
    body: `${touch ? '底部的横条' : '左侧的列表'}按类型和主题筛选档案，再点一次取消；检索框可按标题、编号或主题，直接飞到那一篇。`,
  },
  {
    target: '.ar-nav a[href="/library/"]',
    title: '接下来去哪',
    body: '「文库 →」进入完整的文库，「← 实验室」回到实验室。右上角的 ? 随时重新打开这份说明。',
  },
], { chrome: ['.ar-top', '.ar-tools', '.ar-rail', '.ar-gauge', '.ar-search', '.ar-hint'], toggleIn: '.ar-tools' });
mountHelp(() => guide.start());

// ---- Card -------------------------------------------------------------------------------
function leave(href: string) {
  $('ar-leave').classList.add('is-on');
  glass();
  setTimeout(() => (location.href = href), 600);
}
const card = createCard({ onClose: () => view?.close(), onGo: leave });
const cardEl = $('ar-card');
/** Mirror the hero slab's pointer tilt on the HTML card, plus a CSS glint where the pointer is. */
function tiltCard(ry: number, rx: number, x: number, y: number, g: number, persp: number, sheet: boolean) {
  cardEl.style.transform = sheet ? '' : `perspective(${persp.toFixed(0)}px) rotateX(${(-rx).toFixed(4)}rad) rotateY(${ry.toFixed(4)}rad)`;
  cardEl.style.setProperty('--gx', `${((x * 0.5 + 0.5) * 100).toFixed(1)}%`);
  cardEl.style.setProperty('--gy', `${((y * 0.5 + 0.5) * 100).toFixed(1)}%`);
  cardEl.style.setProperty('--gl', (sheet ? 0 : g).toFixed(3));
}

// ---- Keys -------------------------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  if (document.activeElement === input) {
    if (e.key === 'Escape') input.blur();
    return;
  }
  helix?.skipIntro();
  const k = e.key;
  if (k === '/') {
    e.preventDefault();
    input.focus();
  } else if (k === 'Escape') view?.close();
  else if (k === 'ArrowUp' || k === 'ArrowDown') {
    e.preventDefault();
    view?.step(k === 'ArrowUp' ? 1 : -1);
    tick(k === 'ArrowUp' ? 1.1 : 0.9);
  } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
    e.preventDefault();
    view?.turn(k === 'ArrowLeft' ? -1 : 1);
    tick(0.8);
  } else if (k === 'Enter' && helix && !(e.target as HTMLElement).closest('button,a,input')) helix.openFront();
});

// ---- Views ------------------------------------------------------------------------------
const veilBar = $('ar-veil-bar');
const veilStage = $('ar-veil-stage');
function progress(p: number, stage: string) {
  veilBar.style.transform = `scaleX(${p})`;
  veilStage.textContent = stage;
}

async function loadView(): Promise<ArchiveView> {
  if (staticMode) return createStatic($('ar-static'), items);
  progress(0.1, 'REQUESTING 3D MODULE');
  try {
    const mod = await import('./helix.ts');
    progress(0.5, 'MODULE LOADED');
    helix = await mod.createHelix({
      host: $('ar-world'),
      tag: $('ar-tag'),
      items,
      tier: tier!,
      frozen,
      autoTier: !frozen && !forcedTier && !savedTier(),
      onProgress: progress,
      // The slab's own tag (#ar-tag, placed by helix.ts) is the label chip: code, title and verb.
      onHover(it) {
        if (it) tick();
      },
      onFly: () => !frozen && glass(),
      onOpenStart(it) {
        card.show(it);
        body.classList.add('is-open');
        if (!frozen) wipe();
      },
      onWipe: (_it, u, rect) => card.wipe(u, rect),
      onClosed() {
        card.hide();
        body.classList.remove('is-open');
      },
      onDepth: depth,
      onTier(t) {
        tier = t;
        stats?.tier(t);
      },
      onFrame: stats ? (ms, calls) => stats.frame(ms, calls) : undefined,
      onTilt: tiltCard,
      onIntroEnd() {
        body.classList.remove('is-intro');
        guide.maybeStart();
      },
    });
    return helix;
  } catch (err) {
    console.warn('[archive] 3D unavailable, using 2D', err);
    $('ar-world').querySelector('canvas')?.remove();
    tier = null;
    stats?.tier(null);
    body.classList.add('is-static');
    return createStatic($('ar-static'), items);
  }
}

async function run() {
  await frame();
  view = await loadView();
  document.addEventListener('visibilitychange', () => view?.pause?.(document.hidden));
  if (arrival) {
    view.render?.();
    requestAnimationFrame(() => void arrival.play().then(() => guide.maybeStart()));
  } else if (helix) {
    // First visit gets the full rise; returning visitors a short one.
    const seen = load('archive:seen') === '1';
    save('archive:seen', '1');
    body.classList.add('is-intro');
    helix.intro({ short: seen });
  } else guide.maybeStart();
  $('ar-veil').classList.add('is-gone');
  body.dataset.phase = 'scene';
  setTimeout(() => $('ar-hint').classList.add('is-dim'), 9000);
}

async function runShot(name: string) {
  $('ar-veil').classList.add('is-gone');
  body.dataset.phase = 'scene';
  view = await loadView();
  const slug = params.get('slug') ?? 'noticing-confusion';
  if (name === 'hover') {
    view.focus(slug, true);
    view.hover(slug);
    view.render?.();
  } else if (name === 'open' || name === 'mobile-open') {
    view.focus(slug, true);
    view.open(slug, { freezeAt: 1 });
  } else if (name === 'tilt') {
    view.focus(slug, true);
    view.open(slug, { freezeAt: 1, tilt: [0.7, -0.45] });
  } else if (name === 'wipe' || (name === 'opening' && params.has('slug'))) {
    // Card mid-decryption (round 1 called this ?shot=opening&slug=…; that URL still works).
    view.focus(slug, true);
    view.open(slug, { freezeAt: 0.5 });
  } else if (name === 'opening') {
    body.classList.add('is-intro');
    view.intro?.({ freezeAt: params.has('u') ? Number(params.get('u')) : 0.5, short: params.has('short') });
  } else if (name === 'filter') {
    const topic = params.get('topic');
    const kind = params.get('kind');
    setFilter(topic ? `topic:${topic}` : kind ? `kind:${kind}` : 'all', true);
  }
  view.render?.();
  await frame();
  view.render?.();
  await frame();
  guide.maybeStart();
  body.dataset.ready = '1';
}

if (shot) void runShot(shot);
else void run();
