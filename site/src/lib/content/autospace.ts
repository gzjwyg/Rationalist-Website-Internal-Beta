// A little space between Chinese and Latin letters or digits where the text has none (「共1728枚」
// reads as 「共 1728 枚」), for browsers without CSS text-autospace: Firefox, and the older Android
// WebViews many readers open links in. The text is not changed, so copying, search and block
// fingerprints see exactly what was written: an empty <span class="as"> marks each boundary and
// reader.css gives it 1/8 em, the space text-autospace adds. Where text-autospace works, the spans
// are hidden and the browser spaces the text itself.

import type { HNode } from './rich.ts';

const CJK = /[⺀-⿟぀-ヿ㄀-ㄯ㐀-䶿一-鿿豈-﫿]/u;
const LATIN = /[A-Za-z0-9À-ɏͰ-ϿЀ-ӿ]/u;
/** Also ends a Latin run on the right: 「16%的」, 「30°的」. */
const LATIN_END = /[A-Za-z0-9À-ɏͰ-ϿЀ-ӿ%°]/u;

/** Not text to space: code and maths keep every character as written; footnote marks are not words. */
const SKIP = new Set(['code', 'pre', 'kbd', 'samp', 'script', 'style', 'svg', 'math', 'textarea', 'sup', 'sub']);
/** Elements that start a new line of text: a boundary never runs across them. */
const BLOCK = new Set(['p', 'div', 'section', 'aside', 'blockquote', 'figure', 'figcaption', 'details', 'summary', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'br', 'img']);

const mark = (): HNode => ({ type: 'element', tagName: 'span', properties: { className: ['as'] }, children: [] });

export function needsSpace(before: string, after: string): boolean {
  return (CJK.test(before) && LATIN.test(after)) || (LATIN_END.test(before) && CJK.test(after));
}

/** Splits one text node at its boundaries; `prev` is the character just before it. */
function spaced(value: string, prev: string): HNode[] {
  const out: HNode[] = [];
  let from = 0;
  let before = prev;
  let i = 0;
  for (const ch of value) {
    if (before && needsSpace(before, ch)) {
      if (i > from) out.push({ type: 'text', value: value.slice(from, i) });
      out.push(mark());
      from = i;
    }
    before = ch;
    i += ch.length;
  }
  if (from < value.length) out.push({ type: 'text', value: value.slice(from) });
  return out;
}

function classes(node: HNode): string[] {
  const c = node.properties?.className;
  return Array.isArray(c) ? c.map(String) : typeof c === 'string' ? c.split(/\s+/) : [];
}

/** Walks the children of `node` in reading order; returns the last character seen. */
function walk(node: HNode, prev: string): string {
  if (!node.children) return prev;
  const out: HNode[] = [];
  for (const k of node.children) {
    if (k.type === 'text') {
      const value = k.value ?? '';
      out.push(...spaced(value, prev));
      if (value) prev = [...value].at(-1)!;
    } else if (k.type === 'element') {
      const tag = k.tagName ?? '';
      // Post bylines (lib/content/post.ts) are laid out as separate boxes, not one run of text.
      if (SKIP.has(tag) || classes(k).some((c) => c === 'post-head' || c.startsWith('katex'))) {
        out.push(k);
        prev = '';
        continue;
      }
      const block = BLOCK.has(tag);
      const last = walk(k, block ? '' : prev);
      out.push(k);
      prev = block ? '' : last;
    } else {
      // Raw HTML (KaTeX output) and comments: nothing to read across.
      out.push(k);
      if (k.type === 'raw') prev = '';
    }
  }
  node.children = out;
  return prev;
}

/** rehype plugin; runs after the glossary marks, so a term is never split by a mark. */
export function rehypeAutospace() {
  return (tree: HNode) => {
    walk(tree, '');
  };
}
