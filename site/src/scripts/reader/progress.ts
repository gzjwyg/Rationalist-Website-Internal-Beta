import { getProgress, load, markChapterRead, setProgress } from '../store.ts';
import type { RecentItem } from '../store.ts';
import { minutesLabel } from '../../lib/ui.ts';

import type { ReaderContext } from './context.ts';
import { $, blockN } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { reader, data: d, url, title, total, position } = ctx;
  // ---- reading progress (kept in this browser only) ---------------------------------
  const saved = getProgress(url);
  let furthest = saved?.block ?? 0;
  // Where the reader is: the first paragraph not yet scrolled past the reader bar. "furthest" (the
  // deepest paragraph seen) counts for 读完; resuming goes back to "pos".
  let pos = saved?.pos ?? saved?.block ?? 0;
  // Only after the reader scrolls: opening the page at the top must not overwrite the old position.
  let moved = false;
  window.addEventListener('scroll', () => (moved = true), { once: true, passive: true });
  let dirty = false;
  let chapterMarked = false;
  // The next chapter or episode (components/NextSteps.astro), kept with this page in 继续阅读.
  const nextCard = document.querySelector<HTMLAnchorElement>('.ns-card[rel="next"]');
  const next = nextCard?.dataset.name ? { url: new URL(nextCard.href).pathname, title: nextCard.dataset.name } : undefined;

  const commit = () => {
    sample();
    const now = position();
    if (moved && now > 0 && now !== pos) {
      pos = now;
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    setProgress(url, { block: furthest, total, at: Date.now(), pos }, { url, title, kind: d.kind!, next });
    if (!chapterMarked && d.work && d.chapter && furthest >= Math.ceil(total * 0.9)) {
      chapterMarked = true;
      markChapterRead(d.work, Number(d.chapter));
    }
  };

  // The deepest paragraph that has reached the upper 60% of the screen, sampled when scrolling
  // pauses and before saving. (Watching every paragraph with an observer costs work on every frame
  // of a scroll; a chapter can have close to a thousand.)
  const sample = () => {
    const line = window.innerHeight * 0.6;
    const at = ctx.blockBelow(line);
    const n = !at ? total : blockN(at) - (at.getBoundingClientRect().top < line ? 0 : 1);
    if (n > furthest) {
      furthest = n;
      dirty = true;
    }
  };
  let pause = 0;
  window.addEventListener('scroll', () => {
    clearTimeout(pause);
    pause = window.setTimeout(sample, 150);
  }, { passive: true });
  sample();

  // Once the title has scrolled up under the bars, the reader bar names the piece, as the sticky
  // header of Wikipedia's Vector 2022 skin does, so a reader deep in a long text knows where they are.
  const head = $<HTMLElement>('.piece-head h1', reader);
  const barTitle = $<HTMLElement>('[data-bar-title]', reader);
  if (head && barTitle)
    new IntersectionObserver(([e]) => barTitle.classList.toggle('on', !e.isIntersecting && e.boundingClientRect.top < 0), {
      rootMargin: '-120px 0px 0px 0px',
    }).observe(head);
  window.setInterval(commit, 3000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && commit());
  window.addEventListener('pagehide', commit);

  // Progress lines (the reader bar's and the reading strip's) and the time left, from the piece's
  // reading time. The reader's place on the page is measured when its size changes, not on every
  // scroll, and the lines move by transform: nothing here asks for layout while scrolling.
  const lines = [...document.querySelectorAll<HTMLElement>('[data-progress]')];
  const lefts = [...document.querySelectorAll<HTMLElement>('[data-left]')];
  const minutes = Number(d.min) || 0;
  let top = 0;
  let span = 1;
  const measure = () => {
    const r = reader.getBoundingClientRect();
    top = r.top + window.scrollY;
    span = r.height - window.innerHeight;
    queue();
  };
  let leftText = '';
  let shown = -1;
  let queued = false;
  const draw = () => {
    queued = false;
    const pct = span > 0 ? Math.min(1, Math.max(0, (window.scrollY - top) / span)) : 1;
    const at = Math.round(pct * 1000);
    if (at === shown) return;
    shown = at;
    for (const l of lines) l.style.transform = `scaleX(${at / 1000})`;
    if (minutes < 2) return;
    const text = pct < 0.02 ? '' : pct > 0.97 ? '读完了' : `剩${minutesLabel(Math.max(1, Math.ceil(minutes * (1 - pct))))}`;
    if (text !== leftText) for (const l of lefts) l.textContent = leftText = text;
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(draw);
  };
  window.addEventListener('scroll', queue, { passive: true });
  const sizes = new ResizeObserver(measure);
  sizes.observe(reader);
  sizes.observe(document.body);
  window.addEventListener('resize', measure);
  measure();

  // Someone who has read nothing else here (most often arriving from a shared link) is told what the
  // site is at the end of the page (components/NextSteps.astro).
  if (!load<RecentItem[]>('recent', []).some((r) => r.url !== url)) {
    const intro = document.querySelector<HTMLElement>('[data-newcomer]');
    if (intro) intro.hidden = false;
  }

  // Offer to resume where the reader left off.
  const resumeAt = saved?.pos ?? saved?.block ?? 0;
  if (saved && resumeAt > 2 && resumeAt < total && !location.hash) {
    const btn = document.createElement('button');
    btn.className = 'btn primary resume';
    btn.type = 'button';
    btn.textContent = `继续上次阅读（第 ${resumeAt} 段）`;
    btn.addEventListener('click', () => {
      const target = document.getElementById(`p-${resumeAt}`);
      target?.scrollIntoView({ block: 'start' });
      target?.classList.add('flash');
      window.setTimeout(() => target?.classList.remove('flash'), 1600);
      btn.remove();
    });
    document.body.append(btn);
    window.setTimeout(() => btn.remove(), 12000);
  }
}
