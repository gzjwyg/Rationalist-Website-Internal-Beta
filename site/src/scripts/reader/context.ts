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
  position = () => {
    const edge = ($('.reader-bar')?.getBoundingClientRect().bottom ?? 0) + 8;
    const at = this.blocks.find((b) => b.getBoundingClientRect().bottom > edge);
    if (!at && this.data.kind === 'episode') {
      return Number(this.reader.querySelector<HTMLElement>('.blk.playing')?.dataset.n) || 0;
    }
    return at ? Number(at.dataset.n) || 0 : this.total;
  };
  shownSidenote = (label: string) => this.reader.querySelector<HTMLElement>(`.sidenotes:not([hidden]) .sidenote[data-fn="${CSS.escape(label)}"]`);
}
