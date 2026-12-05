import type { ReaderContext } from './context.ts';
import { $ } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { reader, position } = ctx;
  // ---- contents in the margin on wide screens (Reader.astro .side-toc), as on LessWrong: the
  // section being read is marked as the reader scrolls.
  const side = $<HTMLElement>('[data-side-toc]', reader);
  if (side) {
    const items = [...side.querySelectorAll<HTMLAnchorElement>('a[data-n]')];
    let current: HTMLAnchorElement | undefined;
    let queued = false;
    const mark = () => {
      queued = false;
      if (!side.getClientRects().length) return;
      const here = position();
      const cur = items.filter((a) => Number(a.dataset.n) <= here).pop();
      if (cur === current) return;
      current?.removeAttribute('aria-current');
      cur?.setAttribute('aria-current', 'location');
      current = cur;
      // A long list keeps the current section in sight.
      if (cur && (cur.offsetTop < side.scrollTop || cur.offsetTop + cur.offsetHeight > side.scrollTop + side.clientHeight)) side.scrollTop = cur.offsetTop - side.clientHeight / 3;
    };
    const later = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(mark);
    };
    addEventListener('scroll', later, { passive: true });
    addEventListener('resize', later);
    document.addEventListener('rw:pref', later);
    mark();
    $('[data-to-top]', side)?.addEventListener('click', () => scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  }

}
