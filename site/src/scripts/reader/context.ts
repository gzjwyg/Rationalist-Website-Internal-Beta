import { toast } from '../store.ts';
import { $ } from './dom.ts';

// Features own their listeners and local state. These are the only shared services:
// menu/share expose commands; terms/notes/hover share one popover. No feature imports another feature.
export class ReaderContext {
  readonly data: DOMStringMap;
  readonly url: string;
  readonly title: string;
  readonly total: number;
  readonly blocks: HTMLElement[];
  readonly menu = $<HTMLElement>('#blk-menu')!;
  readonly popover = {
    el: $<HTMLElement>('#term-pop')!,
    hoverFrom: null as HTMLElement | null,
    pinned: false,
    popFrom: null as string | null,
    showTerm: undefined as ((el: HTMLElement) => void) | undefined,
    showNote: undefined as ((el: HTMLAnchorElement) => void) | undefined,
  };
  readonly toast = toast;
  closeMenu!: (refocus?: boolean) => void;
  openShare!: (zh: string, en: string) => void;

  constructor(readonly reader: HTMLElement) {
    const d = this.data = reader.dataset;
    this.url = d.url!;
    this.title = d.title!;
    this.total = Number(d.total);
    this.blocks = [...reader.querySelectorAll<HTMLElement>('.blk')];
  }
  pageUrl = (id?: string) => `${location.origin}${this.url}${id ? `#${id}` : ''}`;
  /** The first block whose bottom is below `y` (viewport px), by binary search: a long chapter has
   *  hundreds of blocks, and this runs while scrolling. Blocks in a closed transcript part have no box. */
  blockBelow = (y: number): HTMLElement | undefined => {
    const b = this.blocks;
    let lo = 0;
    let hi = b.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const r = b[mid].getBoundingClientRect();
      if (r.height === 0) return b.find((x) => x.getBoundingClientRect().bottom > y);
      if (r.bottom > y) hi = mid;
      else lo = mid + 1;
    }
    return b[lo];
  };
  /** The paragraph being read: the first one not yet scrolled past the bars (or the reading strip). */
  position = () => {
    const bottom = (sel: string) => $(sel)?.getBoundingClientRect().bottom ?? 0;
    const edge = Math.max(0, bottom('.reader-bar'), bottom('.read-strip')) + 8;
    const at = this.blockBelow(edge);
    if (!at && this.data.kind === 'episode') {
      return Number(this.reader.querySelector<HTMLElement>('.blk.playing')?.dataset.n) || 0;
    }
    return at ? Number(at.dataset.n) || 0 : this.total;
  };
  shownSidenote = (label: string) => this.reader.querySelector<HTMLElement>(`.sidenotes:not([hidden]) .sidenote[data-fn="${CSS.escape(label)}"]`);
}
