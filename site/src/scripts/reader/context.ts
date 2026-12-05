import { ASK } from '../../config.ts';
import type { Difficulty } from '../../lib/progression.ts';
import type { PieceFacts } from '../progress.ts';
import type { initSettle } from '../settle.ts';
import { toast } from '../store.ts';
import { $ } from './dom.ts';

// Features own their listeners and local state. These are the only shared services:
// menu/report/share expose commands; terms/notes/hover share one popover; podcast reports
// listening to the same settle controller as progress. No feature imports another feature.
export class ReaderContext {
  readonly data: DOMStringMap;
  readonly url: string;
  readonly title: string;
  readonly total: number;
  readonly facts: PieceFacts;
  readonly askHref: string;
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
  openReport!: (block: HTMLElement | null, quote?: string) => void;
  settle!: ReturnType<typeof initSettle>;

  constructor(readonly reader: HTMLElement) {
    const d = this.data = reader.dataset;
    this.url = d.url!;
    this.title = d.title!;
    this.total = Number(d.total);
    this.facts = {
      key: d.key ?? '', title: this.title, chars: Number(d.chars) || 0,
      d: (Number(d.difficulty) || 1) as Difficulty,
      skills: (d.skills ?? '').split(' ').filter(Boolean),
    };
    this.blocks = [...reader.querySelectorAll<HTMLElement>('.blk')];
    this.askHref = d.kind === 'chapter'
      ? ASK.works.some((w) => w.key === d.work)
        ? `/ask/?work=${encodeURIComponent(d.work!)}` : '/ask/?scope=all'
      : '/ask/?scope=library';
  }
  pageUrl = (id?: string) => `${location.origin}${this.url}${id ? `#${id}` : ''}`;
  position = () => {
    const edge = ($('.reader-bar')?.getBoundingClientRect().bottom ?? 0) + 8;
    const at = this.blocks.find((b) => b.getBoundingClientRect().bottom > edge);
    return at ? Number(at.dataset.n) || 0 : this.total;
  };
  shownSidenote = (label: string) => this.reader.querySelector<HTMLElement>(`.sidenotes:not([hidden]) .sidenote[data-fn="${CSS.escape(label)}"]`);
}
