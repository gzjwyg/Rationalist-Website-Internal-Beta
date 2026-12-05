import type { ReaderContext } from './context.ts';
import { $ } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { reader, position } = ctx;
  // ---- contents from the reader bar, with the current section marked ----------------------
  const tocBtn = $<HTMLButtonElement>('[data-toc-open]');
  const tocList = $('.toc ol', reader);
  if (tocBtn && tocList) {
    const tocPop = document.createElement('nav');
    tocPop.className = 'popover toc-pop';
    tocPop.setAttribute('aria-label', '目录');
    tocPop.hidden = true;
    tocPop.append(tocList.cloneNode(true));
    // Inside the sticky bar, so it moves with the bar when the header slides in or out.
    const bar = tocBtn.closest<HTMLElement>('.reader-bar')!;
    bar.append(tocPop);
    const links = [...tocPop.querySelectorAll<HTMLAnchorElement>('a[href^="#p-"]')];
    const closeToc = () => {
      tocPop.hidden = true;
      tocBtn.setAttribute('aria-expanded', 'false');
    };
    let openedAt = 0;
    tocBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!tocPop.hidden) return closeToc();
      openedAt = scrollY;
      const here = position();
      const cur = links.filter((a) => Number(a.hash.slice(3)) <= here).pop();
      links.forEach((a) => (a === cur ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current')));
      tocBtn.setAttribute('aria-expanded', 'true');
      tocPop.hidden = false;
      const b = bar.getBoundingClientRect();
      const right = b.right - tocBtn.getBoundingClientRect().right;
      tocPop.style.right = `${Math.max(8, Math.min(right, b.width - tocPop.offsetWidth - 8))}px`;
      const first = cur ?? links[0];
      if (first) {
        tocPop.scrollTop = first.offsetTop - tocPop.clientHeight / 3;
        first.focus({ preventScroll: true });
      }
    });
    tocPop.addEventListener('click', (e) => (e.target as HTMLElement).closest('a') && closeToc());
    document.addEventListener('click', (e) => !tocPop.hidden && !tocPop.contains(e.target as Node) && closeToc());
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || tocPop.hidden) return;
      closeToc();
      tocBtn.focus();
    });
    // Scrolling the page away closes it (focusing a link can fire a scroll event without moving).
    addEventListener('scroll', () => !tocPop.hidden && Math.abs(scrollY - openedAt) > 40 && closeToc(), { passive: true });
  }

}
