import { getPref } from '../prefs.ts';

import type { ReaderContext } from './context.ts';

export function init(ctx: ReaderContext) {
  const { reader, popover, shownSidenote } = ctx;
  const pop = popover.el;
  // ---- hovering (a pointer that can hover): notes and terms open while it rests on them, as on
  // LessWrong, and close when it moves away; a click pins one open until a click elsewhere. Terms
  // wait a little longer, so a pointer passing over the text does not set them off.
  const canHover = matchMedia('(hover: hover) and (pointer: fine)');
  let hoverTimer = 0;
  let leaveTimer = 0;
  reader.addEventListener('pointerover', (e) => {
    if (!canHover.matches || e.pointerType !== 'mouse') return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('.fnref a, .term');
    if (!el || (el.matches('.term') && getPref('terms') === 'off')) return;
    if (el.matches('.fnref a') && shownSidenote(el.dataset.fn!)) return;
    window.clearTimeout(leaveTimer);
    if (!pop.hidden && (popover.pinned || popover.hoverFrom === el)) return;
    window.clearTimeout(hoverTimer);
    hoverTimer = window.setTimeout(() => {
      if (el.matches('.term')) popover.showTerm!(el);
      else popover.showNote!(el as HTMLAnchorElement);
      popover.hoverFrom = el;
      popover.pinned = false;
    }, el.matches('.term') ? 450 : 250);
  });
  const hoverOut = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const from = (e.target as HTMLElement).closest?.('.fnref a, .term');
    if (!from && !pop.contains(e.target as Node)) return;
    const to = e.relatedTarget as Node | null;
    if (to && (pop.contains(to) || from?.contains(to) || popover.hoverFrom?.contains(to))) return;
    window.clearTimeout(hoverTimer);
    if (popover.pinned || !popover.hoverFrom) return;
    window.clearTimeout(leaveTimer);
    leaveTimer = window.setTimeout(() => {
      if (popover.pinned) return;
      pop.hidden = true;
      popover.hoverFrom = null;
    }, 250);
  };
  reader.addEventListener('pointerout', hoverOut);
  pop.addEventListener('pointerout', hoverOut);
  pop.addEventListener('pointerover', () => window.clearTimeout(leaveTimer));

}
