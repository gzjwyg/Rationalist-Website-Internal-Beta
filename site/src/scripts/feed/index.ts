// The feed (信息流) on the home page and /feed/: an endless stream of cards mixed from the JSON
// pages under /data/feed/ (src/lib/feed.ts) plus calibration quiz cards made here.
//
// - Order: a daily, per-visitor seed shuffles everything except pieces, which come newest first,
//   unread before read, nudged towards the topics the reader has liked.
// - Interactions: like (also double-tap on quotes, terms and quizzes), save, share, "not
//   interested" with undo, term cards that flip, quizzes that earn XP, J/K/L/S/O keys.
// - Coming back from a card restores the position. Nothing leaves the browser.

import { markChallenges } from '../challenge.ts';
import { load, loadSession, saveSession } from '../store.ts';

import { initActions } from './actions.ts';
import { render } from './cards/index.ts';
import { initKeys } from './keys.ts';
import { Composer } from './sources.ts';
import type { Progress } from './state.ts';
import { store, visitorSeed } from './state.ts';
import type { Index, Tab } from './types.ts';

const TABS: Record<string, Tab> = {
  rec: { label: '推荐', pattern: ['piece', 'piece', 'quote', 'term', 'piece', 'calib', 'guide', 'piece', 'quote', 'drill', 'faq', 'piece', 'lab', 'term', 'piece', 'dir'] },
  article: { label: '文章', pattern: ['piece', 'piece', 'quote'], keep: (c) => (c.t === 'piece' && c.kind === 'article') || (c.t === 'quote' && c.pk === 'article') },
  fiction: { label: '小说', pattern: ['piece', 'quote'], keep: (c) => (c.t === 'piece' && c.kind === 'chapter') || (c.t === 'quote' && c.pk === 'chapter') },
  podcast: { label: '播客', pattern: ['piece', 'quote'], keep: (c) => (c.t === 'piece' && c.kind === 'episode') || (c.t === 'quote' && c.pk === 'episode') },
  term: { label: '术语', pattern: ['term'] },
  quiz: { label: '测一测', pattern: ['calib', 'drill', 'faq', 'calib', 'drill', 'guide'] },
};

const BATCH = 8;

export function initFeed(root: HTMLElement) {
  const list = root.querySelector<HTMLElement>('[data-feed-list]')!;
  const sentinel = root.querySelector<HTMLElement>('[data-feed-more]')!;
  const tabs = root.querySelector<HTMLElement>('[data-feed-tabs]')!;
  const snap = root.dataset.mode === 'snap';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const posKey = `feed:pos:${location.pathname}`;

  const index = JSON.parse(root.dataset.index!) as Index;
  let tab = 'rec';
  let seed = '';
  let composer: Composer | null = null;
  let busy = false;
  let ended = false;
  let generation = 0;

  const day = new Date().toISOString().slice(0, 10);
  const freshSeed = (extra = '') => `${visitorSeed()}:${day}:${tab}${extra}`;

  // Cards ease in as they arrive in view (one observer for all).
  const appear = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          e.target.classList.add('is-in');
          appear.unobserve(e.target);
        }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );

  function skeletons(on: boolean) {
    root.querySelectorAll('.fc-skel').forEach((s) => s.remove());
    if (on) for (let i = 0;i < 2;i++) list.insertAdjacentHTML('beforeend', '<div class="fc fc-skel" aria-hidden="true"><i></i><i></i><i></i></div>');
  }

  async function more(target = BATCH) {
    if (busy || ended || !composer) return;
    busy = true;
    list.setAttribute('aria-busy', 'true');
    const gen = generation;
    const slow = window.setTimeout(() => skeletons(true), 150);
    const batch = await composer.next(target);
    window.clearTimeout(slow);
    skeletons(false);
    list.setAttribute('aria-busy', 'false');
    if (gen !== generation) return void (busy = false);
    const likes = store.likes();
    const saves = store.saves();
    const progress = load<Progress>('progress', {});
    for (const c of batch) {
      const el = render(c, likes, saves, progress);
      if (reduced) el.classList.add('is-in');
      else appear.observe(el);
      list.append(el);
    }
    markChallenges(list);
    if (composer.exhausted || batch.length === 0) end();
    busy = false;
  }

  function end() {
    ended = true;
    const served = composer?.served ?? 0;
    const hiddenN = store.hidden().size;
    list.insertAdjacentHTML(
      'beforeend',
      `<div class="fc fc-end"><p>${served ? `到底了 · 这一栏的 ${served} 张卡片都刷完了` : '这一栏没有更多卡片了'}</p>
        <div>${served ? '<button type="button" class="btn primary" data-reseed>换个顺序再刷一遍</button>' : ''}${hiddenN ? `<button type="button" class="btn${served ? '' : ' primary'}" data-unhide>恢复 ${hiddenN} 张已隐藏的卡片</button>` : ''
      }<a class="btn" href="/ask/">去问 AI</a><a class="btn" href="/lab/gallery/">去实验室</a></div></div>`,
    );
  }

  async function start(newSeed?: string) {
    generation++;
    ended = false;
    busy = false;
    seed = newSeed ?? freshSeed();
    list.innerHTML = '';
    composer = new Composer(TABS[tab], index, seed);
    await more();
    if (!ended) io.observe(sentinel);
  }

  // Load the next batch well before the reader reaches the end.
  const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void more(), { rootMargin: snap ? '1600px 0px' : '1200px 0px' });

  // ---- tabs
  // The tabs in a tab list of their own; 换一批 is an action beside them, not a tab.
  tabs.innerHTML =
    `<div class="feed-tablist" role="tablist" aria-label="信息流分栏">${Object.entries(TABS)
      .map(([k, t]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}">${t.label}</button>`)
      .join('')}</div>` + `<button type="button" class="fc-shuffle" data-reshuffle title="换一批" aria-label="换一批">↻<span> 换一批</span></button>`;
  tabs.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b) return;
    if (b.dataset.reshuffle !== undefined) return void start(freshSeed(':' + Math.random().toString(36).slice(2, 6)));
    if (!b.dataset.tab || b.dataset.tab === tab) return;
    tab = b.dataset.tab;
    tabs.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    if (root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: 'start' });
    void start();
  });

  const actions = initActions({ list, reduced, start, freshSeed, seed: () => seed });
  initKeys({ list, snap, reduced, ...actions });

  // ---- back to top
  const up = root.querySelector<HTMLButtonElement>('[data-feed-top]');
  if (up) {
    const show = () => (up.hidden = scrollY < innerHeight * 2);
    addEventListener('scroll', show, { passive: true });
    up.addEventListener('click', () => root.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }));
  }

  // ---- the title of the piece being opened moves into the article heading (view transitions)
  let named: HTMLElement | null = null;
  list.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest('.fc-piece a.fc-main');
    if (!a) return;
    if (named) named.style.viewTransitionName = '';
    named = a.closest<HTMLElement>('.fc-title');
    if (named) named.style.viewTransitionName = 'piece-title';
  });

  // ---- keep the place when the reader comes back from a card
  const remember = () => saveSession(posKey, { tab, seed, count: list.querySelectorAll('.fc:not(.fc-skel):not(.fc-end)').length, y: scrollY });
  addEventListener('pagehide', remember);
  list.addEventListener('click', (e) => (e.target as HTMLElement).closest('a') && remember());

  async function restore(): Promise<boolean> {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const pos = loadSession<{ tab: string; seed: string; count: number; y: number } | null>(posKey, null);
    if (nav?.type !== 'back_forward' || !pos || !TABS[pos.tab]) return false;
    tab = pos.tab;
    tabs.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String((x as HTMLElement).dataset.tab === tab)));
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    await start(pos.seed);
    while (!ended && list.querySelectorAll('.fc:not(.fc-skel):not(.fc-end)').length < pos.count) await more();
    list.querySelectorAll('.fc').forEach((el) => el.classList.add('is-in'));
    scrollTo(0, pos.y);
    return true;
  }

  void restore().then((done) => {
    if (!done) void start();
  });
}
