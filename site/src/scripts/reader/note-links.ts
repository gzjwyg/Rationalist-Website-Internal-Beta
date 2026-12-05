import type { ReaderContext } from './context.ts';

export function init(ctx: ReaderContext) {
  const { reader, popover } = ctx;
  const pop = popover.el;
  // Each note gets a way back to where it was referenced: the paragraph the reader came from,
  // else the first one that cites it.
  let cameFrom: string | null = null;
  for (const fn of reader.querySelectorAll<HTMLElement>('.fn-blk')) {
    const n = fn.querySelector<HTMLElement>('[id^="fn-"]')?.id.slice(3);
    const ref = n ? reader.querySelector<HTMLElement>(`.fnref a[data-fn="${CSS.escape(n)}"]`)?.closest<HTMLElement>('.blk') : null;
    if (!ref) continue;
    const back = document.createElement('a');
    back.className = 'fn-back';
    back.href = `#${ref.id}`;
    back.textContent = '↩ 回到正文';
    back.addEventListener('click', () => {
      if (cameFrom) back.href = `#${cameFrom}`;
    });
    fn.append(back);
  }
  pop.addEventListener('click', (e) => {
    const link = (e.target as HTMLElement).closest('a');
    if (!link) return;
    if (link.getAttribute('href')?.startsWith('#fn-') || link.getAttribute('href')?.startsWith('#p-')) cameFrom = popover.popFrom;
    pop.hidden = true;
  });
  document.addEventListener('click', (e) => {
    if (!pop.hidden && !pop.contains(e.target as Node)) pop.hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      pop.hidden = true;
      ctx.closeMenu(true);
    }
  });

}
