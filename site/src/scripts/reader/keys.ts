import { getPref, setPref } from '../prefs.ts';

import type { ReaderContext } from './context.ts';
import { $ } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { reader, menu, toast } = ctx;
  // ---- keyboard shortcuts ------------------------------------------------------------
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement).tagName;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target as HTMLElement).isContentEditable) return;
    // Not while a menu, popover, drawer or dialog is in use: the arrows belong to it.
    const busy = !menu.hidden || !!document.querySelector('dialog[open], .cmt-drawer:not([hidden]), .toc-pop:not([hidden])') || !!(e.target as HTMLElement).closest('.menu, .popover');
    if (busy && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
    if (e.key === 'm' && reader.classList.contains('has-en')) {
      const order = ['zh', 'bi', 'en'];
      const next = order[(order.indexOf(getPref('mode')) + 1) % order.length];
      setPref('mode', next);
      toast({ zh: '中文', bi: '中英对照', en: '英文' }[next]!);
    } else if (e.key === 'ArrowLeft') $<HTMLAnchorElement>('[data-prev]')?.click();
    else if (e.key === 'ArrowRight') $<HTMLAnchorElement>('a[data-next]')?.click();
  });
}
