// Markdown → HTML for one block, with glossary terms marked for the popover.

import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkCjkFriendly from 'remark-cjk-friendly';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import { visitParents } from 'unist-util-visit-parents';
import type { Term } from './types.ts';
import { callout, rehypeRich, wrapCallout } from './rich.ts';
import { rehypeAutospace } from './autospace.ts';
import type { HNode, RichContext } from './rich.ts';
import { embedTarget, resolveEmbed, rewriteWikilinks } from './wiki.ts';

export interface TermMatcher {
  regex: RegExp | null;
  /** surface form (lower-cased for English) → term. Non-highlighted terms are kept so that
   *  longest-match works: 理性主义 (not highlighted) must win over 理性 inside it. */
  lookup: Map<string, { id: string; highlight: boolean }>;
  lang: 'zh' | 'en';
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildMatcher(terms: Term[], lang: 'zh' | 'en'): TermMatcher {
  const lookup = new Map<string, { id: string; highlight: boolean }>();
  for (const t of terms) {
    const allowed = lang === 'zh' ? t.highlight_zh : undefined;
    const forms = lang === 'zh' ? [t.zh, ...t.zh_variants, ...t.zh_avoid, ...(allowed ?? [])] : [t.en, ...t.en_variants];
    for (const f of forms) {
      const key = lang === 'en' ? f.toLowerCase() : f;
      if (!f) continue;
      const existing = lookup.get(key);
      // Ambiguous forms still shield shorter substrings, but never guess the intended sense.
      if (existing && existing.id !== t.id) existing.highlight = false;
      else if (!existing) lookup.set(key, { id: t.id, highlight: allowed ? allowed.includes(f) : t.highlight });
    }
  }
  const forms = [...lookup.keys()].sort((a, b) => b.length - a.length).map(form => {
    if (lang === 'en') return escapeRegex(form);
    const start = /^[a-z0-9]/i.test(form) ? '(?<![a-zA-Z0-9])' : '';
    const end = /[a-z0-9]$/i.test(form) ? '(?![a-zA-Z0-9])' : '';
    return start + escapeRegex(form) + end;
  });
  if (!forms.length) return { regex: null, lookup, lang };
  const body = forms.join('|');
  const regex =
    lang === 'en' ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])`, 'giu') : new RegExp(body, 'g');
  return { regex, lookup, lang };
}

/** Per-page state: each term is marked only at its first occurrence. */
export interface MarkState {
  seen: Set<string>;
  used: Set<string>;
}

const SKIP_TAGS = new Set(['a', 'code', 'pre', 'kbd', 'script', 'style']);

function rehypeTerms(options: { matcher: TermMatcher; state: MarkState }) {
  const { matcher, state } = options;
  return (tree: HNode) => {
    if (!matcher.regex) return;
    const targets: { node: HNode; parent: HNode }[] = [];
    visitParents(tree as never, 'text', (node: HNode, ancestors: HNode[]) => {
      if (ancestors.some((a) => a.tagName && SKIP_TAGS.has(a.tagName))) return;
      targets.push({ node, parent: ancestors[ancestors.length - 1] });
    });
    for (const { node, parent } of targets) {
      const text = node.value ?? '';
      const parts: HNode[] = [];
      let last = 0;
      matcher.regex.lastIndex = 0;
      for (let m = matcher.regex.exec(text); m; m = matcher.regex.exec(text)) {
        const surface = m[0];
        const hit = matcher.lookup.get(matcher.lang === 'en' ? surface.toLowerCase() : surface);
        if (!hit || !hit.highlight) continue;
        const id = hit.id;
        state.used.add(id);
        const seenKey = `${matcher.lang}:${id}`;
        if (state.seen.has(seenKey)) continue;
        state.seen.add(seenKey);
        if (m.index > last) parts.push({ type: 'text', value: text.slice(last, m.index) });
        parts.push({
          type: 'element',
          tagName: 'span',
          properties: { className: ['term'], dataTerm: id, tabIndex: 0, role: 'button' },
          children: [{ type: 'text', value: surface }],
        });
        last = m.index + surface.length;
      }
      if (!parts.length) continue;
      if (last < text.length) parts.push({ type: 'text', value: text.slice(last) });
      const children = parent.children!;
      children.splice(children.indexOf(node), 1, ...parts);
    }
  };
}

/** Links and pictures keep only web, mail and in-site addresses. Article text can arrive from an
 *  imported package (the first shelf), so a `javascript:` or `data:` address is dropped, not
 *  rendered; browsers ignore spaces and control characters inside a scheme, so those go first. */
const SAFE_URL = /^(?:https?:|mailto:|[#/?.]|[^:]*$)/i;
function rehypeSafeLinks() {
  return (tree: HNode) => {
    visitParents(tree as never, 'element', (node: HNode) => {
      const props = node.properties;
      if (!props) return;
      for (const key of ['href', 'src']) {
        const value = props[key];
        if (typeof value === 'string' && !SAFE_URL.test(value.replace(/[\u0000-\u0020]+/g, ''))) delete props[key];
      }
    });
  };
}

function renderBody(markdown: string, matcher: TermMatcher | undefined, state: MarkState | undefined, rich: RichContext): string {
  // Raw HTML in Markdown is dropped by remark-rehype; the only raw nodes left are KaTeX output.
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkCjkFriendly).use(remarkRehype).use(rehypeSafeLinks).use(rehypeRich, { ctx: rich });
  if (matcher && state) processor.use(rehypeTerms, { matcher, state });
  processor.use(rehypeAutospace);
  processor.use(rehypeStringify, { allowDangerousHtml: true });
  return String(processor.processSync(markdown));
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * `![[目标#p-N]]`: the paragraph quoted in place, with a link back to it. It is rendered as on its
 * own page (pictures, formulas, links), without footnote marks or glossary marks.
 */
function renderEmbed(target: string, rich: RichContext): string {
  const w = rich.wiki!;
  const e = resolveEmbed(target, w.index, w.self, w.lang);
  if ('error' in e) {
    rich.problems?.push({ level: 'error', message: e.error });
    return `<p>${escHtml(target)}</p>`;
  }
  const inner = renderMarkdown(e.markdown, undefined, undefined, {
    mediaBase: e.page.mediaBase,
    dir: e.page.dir,
    links: rich.links,
    wiki: { index: w.index, self: e.page.key, lang: w.lang },
    problems: [],
    math: rich.math,
  });
  return `<figure class="quote-embed"><blockquote>${inner}</blockquote><figcaption><a class="quote-src local" href="${escHtml(e.url)}" data-embed>${escHtml(e.label)}</a></figcaption></figure>`;
}

/** One block (or a note / FAQ answer) to HTML. A block that is a callout is wrapped whole; with
 *  `rich.wiki`, a block that is only `![[…]]` is a quoted paragraph and `[[…]]` become links. */
export function renderMarkdown(markdown: string, matcher?: TermMatcher, state?: MarkState, rich: RichContext = {}): string {
  if (rich.wiki) {
    const target = embedTarget(markdown);
    if (target) return renderEmbed(target, rich);
    markdown = rewriteWikilinks(markdown, rich.wiki.index, rich.wiki.self, (message) => rich.problems?.push({ level: 'error', message }), rich.wiki.lang);
  }
  const c = callout(markdown);
  if (c) return wrapCallout(c, renderBody(c.body, matcher, state, rich), rich);
  return renderBody(markdown, matcher, state, rich);
}
