// Rich content inside blocks: math, local images as figures, links (external or mapped to our own
// translation), footnote references, and whole-block callouts (spoiler / details / embed).
// The syntax is documented in docs/CONTENT_FORMAT.md#rich-content; the importer (docs/IMPORT.md)
// produces exactly this.

import path from 'node:path';
import katex from 'katex';
import { visitParents } from 'unist-util-visit-parents';
import { avatarUrl, imageInfo, IMAGE_WARN_BYTES } from './media.ts';
import type { PostHead } from './post.ts';
import { NARRATION } from './post.ts';
import type { WikiIndex } from './wiki.ts';
import { blockQuote } from './wiki.ts';

export interface HNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HNode[];
}

/** Per-piece rendering context, filled by the loader. Everything is optional, so notes and FAQ
 *  answers can render without it. */
export interface RichContext {
  /** Public URL prefix of this piece's images, e.g. "/media/library/slug/". */
  mediaBase?: string;
  /** The piece folder, to read image sizes. */
  dir?: string;
  /** Normalized source URL → the URL of our translation (see normalizeUrl). */
  links?: Map<string, string>;
  /** Footnote label → display number. */
  footnotes?: Map<string, number>;
  /** Footnote labels referenced so far. */
  footnotesUsed?: Set<string>;
  /** Problems found while rendering; the loader reports them as errors or warnings. */
  problems?: { level: 'error' | 'warning'; message: string }[];
  /** Set when a block rendered math, so the page loads the KaTeX stylesheet. */
  math?: { used: boolean };
  /** Set by the loader while it renders a block that parsePostHead accepted (lib/content/post.ts). */
  post?: PostHead;
  /** 双链 (lib/content/wiki.ts): every page's titles and blocks, this page's key, and the language
   *  of the block being rendered. Without it `[[…]]` stays as typed. */
  wiki?: { index: WikiIndex; self?: string; lang: 'zh' | 'en' };
}

/**
 * Normalizes a URL for matching links in an original article against `source_url` of the pieces
 * we host. Host without www, path without trailing slash, no query or hash. LessWrong / GreaterWrong
 * post URLs reduce to the post id, so a link with a different slug still matches.
 */
export function normalizeUrl(href: string): string | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  let host = u.hostname.toLowerCase().replace(/^www\./, '');
  let p = u.pathname.replace(/\/+$/, '');
  if (host === 'greaterwrong.com') host = 'lesswrong.com';
  if (host === 'lesswrong.com' || host === 'alignmentforum.org') {
    const m = p.match(/^\/(?:s\/[^/]+\/)?p(?:osts)?\/([A-Za-z0-9]+)/);
    if (m) p = `/posts/${m[1]}`;
  }
  return host + p.toLowerCase();
}

function cls(node: HNode): string[] {
  const c = node.properties?.className;
  return Array.isArray(c) ? (c as string[]) : typeof c === 'string' ? c.split(' ') : [];
}

function textOf(node: HNode): string {
  if (node.type === 'text') return node.value ?? '';
  return (node.children ?? []).map(textOf).join('');
}

function renderTex(tex: string, display: boolean, ctx: RichContext): HNode {
  try {
    const html = katex.renderToString(tex, { displayMode: display, throwOnError: true, output: 'htmlAndMathml', strict: 'ignore' });
    if (ctx.math) ctx.math.used = true;
    return { type: 'raw', value: display ? `<div class="math-display">${html}</div>` : html };
  } catch (e) {
    ctx.problems?.push({ level: 'error', message: `公式无法解析 / invalid TeX: ${tex.slice(0, 80)} (${(e as Error).message})` });
    return { type: 'element', tagName: 'code', properties: { className: ['math-error'] }, children: [{ type: 'text', value: tex }] };
  }
}

function resolveImage(img: HNode, ctx: RichContext) {
  const props = img.properties ?? (img.properties = {});
  const src = String(props.src ?? '');
  props.loading = 'lazy';
  props.decoding = 'async';
  if (/^https?:\/\//i.test(src)) {
    ctx.problems?.push({ level: 'error', message: `图片应保存到本地 img/ 目录（境外图片在国内常加载失败）/ remote image: ${src}` });
    return;
  }
  if (src.startsWith('/') || src.startsWith('data:') || !ctx.mediaBase || !ctx.dir) return;
  const rel = src.replace(/^\.\//, '');
  const info = imageInfo(path.join(ctx.dir, rel));
  if (!info) {
    ctx.problems?.push({ level: 'error', message: `找不到图片或格式不支持 / missing image: ${rel}` });
    return;
  }
  props.src = ctx.mediaBase + rel;
  if (info.width && info.height) {
    props.width = info.width;
    props.height = info.height;
  }
  if (info.bytes > IMAGE_WARN_BYTES)
    ctx.problems?.push({ level: 'warning', message: `图片过大（${Math.round(info.bytes / 1024)} KB），建议压缩到 600 KB 以下 / large image: ${rel}` });
}

const CLOSING_PUNCT = /^[。，、；：！？）」』》〉”’…]+/;
const FN_REF = /\[\^([^\]\s]+)\]/g;
const HAS_FN_REF = /\[\^[^\]\s]+\]/;

/** rehype plugin: everything in this file except callouts, which are handled per block. */
export function rehypeRich(options: { ctx: RichContext }) {
  const { ctx } = options;
  return (tree: HNode) => {
    const replace: { parent: HNode; node: HNode; with: HNode[] }[] = [];
    visitParents(tree as never, (node: HNode, ancestors: HNode[]) => {
      const parent = ancestors[ancestors.length - 1];
      if (!parent) return;
      if (node.type === 'element') {
        const c = cls(node);
        // remark-math → <code class="math-inline"> and <pre><code class="math-display">.
        if (node.tagName === 'code' && c.includes('math-inline')) {
          const math = renderTex(textOf(node), false, ctx);
          // Keep closing CJK punctuation on the formula's line, so "。" never wraps alone.
          const next = parent.children?.[parent.children.indexOf(node) + 1];
          const punct = next?.type === 'text' ? next.value?.match(CLOSING_PUNCT)?.[0] : undefined;
          if (next && punct) {
            next.value = next.value!.slice(punct.length);
            replace.push({ parent, node, with: [{ type: 'element', tagName: 'span', properties: { className: ['nobr'] }, children: [math, { type: 'text', value: punct }] }] });
          } else replace.push({ parent, node, with: [math] });
          return 'skip';
        }
        if (node.tagName === 'pre' && node.children?.some((k) => k.tagName === 'code' && cls(k).includes('math-display'))) {
          replace.push({ parent, node, with: [renderTex(textOf(node), true, ctx)] });
          return 'skip';
        }
        if (ctx.post && node.tagName === 'p' && parent.type === 'root') {
          postHead(node, ctx.post, ctx);
          return 'skip';
        }
        if (node.tagName === 'img') resolveImage(node, ctx);
        if (node.tagName === 'a') linkify(node, ctx);
        // A paragraph that is only an image becomes a figure; the image title is the caption.
        if (node.tagName === 'p') {
          const kids = (node.children ?? []).filter((k) => !(k.type === 'text' && !k.value?.trim()));
          if (kids.length === 1 && kids[0].tagName === 'img') {
            const img = kids[0];
            resolveImage(img, ctx);
            const caption = img.properties?.title;
            delete img.properties!.title;
            node.tagName = 'figure';
            node.properties = { className: ['fig'] };
            node.children = [img];
            if (caption) node.children.push({ type: 'element', tagName: 'figcaption', properties: {}, children: [{ type: 'text', value: String(caption) }] });
            return 'skip';
          }
        }
      }
      if (node.type === 'text' && node.value && HAS_FN_REF.test(node.value)) {
        if (ancestors.some((a) => a.tagName === 'code' || a.tagName === 'pre' || a.tagName === 'a')) return;
        replace.push({ parent, node, with: footnoteRefs(node.value, ctx) });
      }
    });
    for (const r of replace) {
      const kids = r.parent.children!;
      const i = kids.indexOf(r.node);
      if (i >= 0) kids.splice(i, 1, ...r.with);
    }
  };
}

const el = (tagName: string, className: string, children: HNode[]): HNode => ({ type: 'element', tagName, properties: { className: [className] }, children });
const txt = (value: string): HNode => ({ type: 'text', value });

/**
 * A post header (lib/content/post.ts) as a byline: the icon, then the name, the screen name and
 * a 旁白 tag on narration posts. The icon's alt is empty because the name follows it.
 */
function postHead(p: HNode, head: PostHead, ctx: RichContext) {
  const img = p.children?.find((k) => k.tagName === 'img');
  // Keep anonymous author breaks in the block index so review anchors stay stable.
  if (!img && head.name === '旁白' && !head.hint) {
    p.properties = { className: ['post-head', 'anonymous-break'], ariaHidden: 'true' };
    p.children = [];
    return;
  }
  const who = [el('strong', 'ph-name', [txt(head.name)])];
  if (head.hint) who.push(el('span', 'ph-hint', [txt(head.hint)]));
  if (head.narration) who.push(el('span', 'ph-tag', [txt(NARRATION)]));
  p.properties = { className: ['post-head'] };
  p.children = [];
  if (img) {
    const rel = String(img.properties?.src ?? '').replace(/^\.\//, '');
    resolveImage(img, ctx);
    // One URL per icon for the whole book, scaled to the size it shows at (lib/content/media.ts).
    if (ctx.dir && ctx.mediaBase && img.properties!.src === ctx.mediaBase + rel) img.properties!.src = avatarUrl(path.join(ctx.dir, rel));
    img.properties = { ...img.properties, alt: '', className: ['avatar'] };
    delete img.properties.title;
    p.children.push(img);
  }
  p.children.push(el('span', 'ph-who', who));
}

/**
 * Sorts the links of a text into the three kinds readers see in different colours (reader.css):
 * `local`, a translation on this site (a mapped original or an in-site page); `gloss`, a glossary
 * entry; `ext`, anything else on the web, opened in a new tab. Anchors and mail links stay plain.
 */
function linkify(a: HNode, ctx: RichContext) {
  const props = a.properties ?? (a.properties = {});
  const href = String(props.href ?? '');
  if (/^\/glossary\//.test(href)) {
    props.className = ['gloss'];
    return;
  }
  // An in-site page, not a file such as /glossary.tsv or a picture under /media/.
  if (/^\/(?!\/)/.test(href) && !/\.[a-z0-9]+(?:[?#]|$)/i.test(href)) {
    props.className = ['local'];
    // A link to one paragraph carries that paragraph, for its hover card (scripts/preview.ts).
    const m = href.match(/^(\/[^#?]+\/)#p-(\d+)$/);
    const page = m && ctx.wiki?.index.byUrl.get(m[1]);
    if (page && page.zh.length) {
      const n = Number(m![2]);
      const quote = blockQuote(page, n, ctx.wiki!.lang);
      if (quote) {
        props.dataQuote = quote;
        props.dataQuoteN = n;
      }
    }
    return;
  }
  if (!/^https?:\/\//i.test(href)) return;
  const norm = normalizeUrl(href);
  const local = norm ? ctx.links?.get(norm) : undefined;
  if (local) {
    props.href = local;
    props.dataSrc = href;
    props.title = '本站译文';
    props.className = ['local'];
    return;
  }
  props.target = '_blank';
  props.rel = 'noopener';
  props.className = ['ext'];
}

function footnoteRefs(text: string, ctx: RichContext): HNode[] {
  const out: HNode[] = [];
  let last = 0;
  FN_REF.lastIndex = 0;
  for (let m = FN_REF.exec(text); m; m = FN_REF.exec(text)) {
    const label = m[1];
    const n = ctx.footnotes?.get(label);
    if (n === undefined) {
      ctx.problems?.push({ level: 'error', message: `脚注 [^${label}] 没有对应的定义 / footnote without definition` });
      continue;
    }
    ctx.footnotesUsed?.add(label);
    if (m.index > last) out.push({ type: 'text', value: text.slice(last, m.index) });
    out.push({
      type: 'element',
      tagName: 'sup',
      properties: { className: ['fnref'] },
      children: [{ type: 'element', tagName: 'a', properties: { href: `#fn-${label}`, dataFn: label, ariaLabel: `注释 ${n}` }, children: [{ type: 'text', value: String(n) }] }],
    });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: 'text', value: text.slice(last) });
  return out;
}

// ---- Whole-block syntax -------------------------------------------------------------------------

/** `[^label]: text` as a whole block. */
const FN_DEF = /^\[\^([^\]\s]+)\]:[ \t]*/;

export function footnoteDefinition(block: string): { label: string; body: string } | null {
  const m = block.match(FN_DEF);
  return m ? { label: m[1], body: block.slice(m[0].length).replace(/\n[ \t]+/g, '\n') } : null;
}

export type CalloutKind = 'spoiler' | 'details' | 'embed' | 'note' | 'tip' | 'warning' | 'quote' | 'summary';

/**
 * Obsidian's callout names, each drawn as one of five boxes, with the words shown when the callout
 * has no title of its own. Callouts are for boxes the original has (a summary at the top, a
 * highlighted warning), not for adding text: translator's notes go in notes.yaml.
 */
const CALLOUT_TYPES: Record<string, [CalloutKind, string]> = {
  note: ['note', '说明'],
  info: ['note', '说明'],
  example: ['note', '例子'],
  question: ['note', '问题'],
  faq: ['note', '问题'],
  tip: ['tip', '提示'],
  hint: ['tip', '提示'],
  important: ['tip', '重要'],
  warning: ['warning', '注意'],
  caution: ['warning', '注意'],
  attention: ['warning', '注意'],
  danger: ['warning', '危险'],
  quote: ['quote', '引文'],
  cite: ['quote', '引文'],
  summary: ['summary', '摘要'],
  tldr: ['summary', '摘要'],
  abstract: ['summary', '摘要'],
};

const CALLOUT = /^>[ \t]?\[!([a-z-]+)\]([+-]?)[ \t]*(.*)$/i;

export interface Callout {
  kind: CalloutKind;
  title: string;
  body: string;
  /** `-`: folded, `+`: open but foldable, '': a plain box (Obsidian's markers after `[!type]`). */
  fold: '' | '+' | '-';
  /** The words for a callout without a title. */
  label: string;
  /** A type Obsidian or this site does not know, drawn as 说明. */
  unknown?: string;
}

/**
 * A block that is a blockquote starting with `[!type]` (with an optional title and fold marker), or
 * a LessWrong-style spoiler (every line starts with `>!`). spoiler, details and embed are this site's
 * own; the rest are Obsidian's.
 */
export function callout(block: string): Callout | null {
  const lines = block.split('\n');
  if (lines.every((l) => /^>!/.test(l))) return { kind: 'spoiler', title: '', body: lines.map((l) => l.replace(/^>![ \t]?/, '')).join('\n'), fold: '', label: '剧透' };
  const m = lines[0].match(CALLOUT);
  if (!m) return null;
  if (!lines.slice(1).every((l) => l.startsWith('>'))) return null;
  const type = m[1].toLowerCase();
  const own = type === 'spoiler' || type === 'details' || type === 'embed';
  const [kind, label] = own ? [type as CalloutKind, type === 'spoiler' ? '剧透' : '展开'] : (CALLOUT_TYPES[type] ?? ['note', '说明']);
  return {
    kind,
    title: m[3].trim(),
    body: lines
      .slice(1)
      .map((l) => l.replace(/^>[ \t]?/, ''))
      .join('\n'),
    fold: own ? '' : (m[2] as Callout['fold']),
    label,
    ...(own || CALLOUT_TYPES[type] ? {} : { unknown: type }),
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function wrapCallout(c: Callout, innerHtml: string, ctx: RichContext): string {
  const { kind, title } = c;
  if (kind === 'spoiler')
    return `<details class="spoiler"><summary><span>${esc(title || '剧透')}</span><small>点击显示</small></summary><div class="callout-body">${innerHtml}</div></details>`;
  if (kind === 'details') return `<details class="more"><summary>${esc(title || '展开')}</summary><div class="callout-body">${innerHtml}</div></details>`;
  if (kind !== 'embed') {
    if (c.unknown) ctx.problems?.push({ level: 'warning', message: `[!${c.unknown}] 不是已知的提示框类型，按「说明」显示。可用：note、tip、warning、quote、summary 等` });
    const head = `<span class="callout-title">${esc(title || c.label)}</span>`;
    const body = innerHtml.trim() ? `<div class="callout-body">${innerHtml}</div>` : '';
    if (c.fold) return `<details class="callout c-${kind}"${c.fold === '+' ? ' open' : ''}><summary>${head}</summary>${body}</details>`;
    return `<div class="callout c-${kind}" role="note"><p class="callout-head">${head}</p>${body}</div>`;
  }
  let host = '';
  try {
    host = new URL(title).hostname.replace(/^www\./, '');
  } catch {
    ctx.problems?.push({ level: 'error', message: `[!embed] 后应是原链接 / embed needs a URL: ${title}` });
  }
  const link = host ? `<a class="embed-src" href="${esc(title)}" target="_blank" rel="noopener">${esc(host)} ↗</a>` : '';
  return `<div class="embed">${link}<div class="callout-body">${innerHtml}</div></div>`;
}
