import type { ReaderContext } from './context.ts';
import { esc, placeBelow } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { reader, popover, shownSidenote } = ctx;
  const pop = popover.el;
  // ---- footnotes: a popover with the note in the current language; the link still jumps there.
  reader.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('.fnref a');
    if (!a || !document.getElementById(`fn-${a.dataset.fn}`)) return;
    e.preventDefault();
    e.stopPropagation();
    const side = shownSidenote(a.dataset.fn!);
    if (side) {
      side.classList.remove('flash');
      void side.offsetWidth;
      side.classList.add('flash');
      return;
    }
    if (!(popover.hoverFrom === a && !pop.hidden)) showNote(a);
    popover.pinned = true;
  });
  function showNote(a: HTMLAnchorElement) {
    const blk = document.getElementById(`fn-${a.dataset.fn}`)?.closest<HTMLElement>('.blk');
    if (!blk) return;
    popover.popFrom = a.closest<HTMLElement>('.blk')?.id ?? null;
    const mode = document.documentElement.dataset.mode;
    const zh = blk.querySelector<HTMLElement>(':scope > .zh');
    const en = blk.querySelector<HTMLElement>(':scope > .en');
    const parts = mode === 'en' ? [en ?? zh] : mode === 'bi' ? [zh, en] : [zh ?? en];
    pop.innerHTML =
      `<div class="fn-pop-n">注释 ${esc(a.textContent ?? '')}</div>` +
      parts.filter((x): x is HTMLElement => !!x).map((x) => `<div class="fn-pop-body" lang="${x.lang}">${x.innerHTML}</div>`).join('') +
      `<p><a href="#${blk.id}">跳到注释</a></p>`;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'fn-dismiss';
    close.textContent = '关闭';
    close.addEventListener('click', () => {
      pop.hidden = true;
      popover.pinned = false;
      a.focus({ preventScroll: true });
    });
    pop.querySelector('.fn-pop-n')?.append(close);
    pop.scrollTop = 0;
    placeBelow(pop, a);
    // Prefer the space above a low reference on phones.
    const rect = a.getBoundingClientRect();
    if (rect.bottom + pop.offsetHeight + 12 > window.innerHeight && rect.top > pop.offsetHeight + 12)
      pop.style.top = (window.scrollY + rect.top - pop.offsetHeight - 6) + 'px';
  }

  ctx.popover.showNote = showNote;

}
