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
    placeBelow(pop, a);
  }

  ctx.popover.showNote = showNote;

}
