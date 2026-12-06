import { getProgress, markChapterRead, setProgress } from '../store.ts';

import type { ReaderContext } from './context.ts';
import { $ } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { reader, data: d, url, title, total, blocks, position } = ctx;
  // ---- reading progress (kept in this browser only) ---------------------------------
  const bar = $<HTMLElement>('[data-progress]', reader);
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

  const commit = () => {
    const now = position();
    if (moved && now > 0 && now !== pos) {
      pos = now;
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    setProgress(url, { block: furthest, total, at: Date.now(), pos }, { url, title, kind: d.kind! });
    if (!chapterMarked && d.work && d.chapter && furthest >= Math.ceil(total * 0.9)) {
      chapterMarked = true;
      markChapterRead(d.work, Number(d.chapter));
    }
  };

  const seen = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const n = Number((en.target as HTMLElement).dataset.n);
        if (n > furthest) {
          furthest = n;
          dirty = true;
        }
      }
    },
    { rootMargin: '0px 0px -40% 0px' },
  );
  blocks.forEach((b) => seen.observe(b));
  window.setInterval(commit, 3000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && commit());
  window.addEventListener('pagehide', commit);

  // Progress line and the time left, from the piece's reading time.
  const leftEl = $<HTMLElement>('[data-left]');
  const minutes = Number(d.min) || 0;
  let leftText = '';
  const onScroll = () => {
    if (!bar) return;
    const rect = reader.getBoundingClientRect();
    const span = rect.height - window.innerHeight;
    const pct = span > 0 ? Math.min(1, Math.max(0, -rect.top / span)) : 1;
    bar.style.width = `${(pct * 100).toFixed(1)}%`;
    if (!leftEl || minutes < 2) return;
    const text = pct < 0.02 ? '' : pct > 0.97 ? '读完了' : `剩约 ${Math.max(1, Math.ceil(minutes * (1 - pct)))} 分钟`;
    if (text !== leftText) leftEl.textContent = leftText = text;
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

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
