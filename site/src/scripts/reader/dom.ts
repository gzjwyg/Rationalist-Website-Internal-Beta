import { plainText } from '../store.ts';

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel);

export const blockText = (blk: HTMLElement, lang: 'zh' | 'en') => plainText(blk.querySelector<HTMLElement>(`:scope > .${lang}`));

export function placeBelow(pop: HTMLElement, anchor: Element, alignRight = false) {
  const r = anchor.getBoundingClientRect();
  pop.hidden = false;
  const w = pop.offsetWidth;
  let left = alignRight ? r.right - w : r.left;
  left = Math.max(8, Math.min(left, document.documentElement.clientWidth - w - 8));
  pop.style.left = `${left + window.scrollX}px`;
  pop.style.top = `${r.bottom + window.scrollY + 6}px`;
}

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
