// 双链, as in Obsidian: `[[目标]]` links to another page of the site by its key, slug or title,
// `[[目标#p-12]]` or `[[目标#小节标题]]` to one paragraph of it, `[[目标|显示文字]]` with other words,
// and a block that is only `![[目标#p-12]]` quotes that paragraph in place (the quote follows the
// target when it is revised). They are resolved when the site is built: a link that matches no page
// stops the build with a message, instead of becoming a dead link. Syntax: docs/CONTENT_FORMAT.md.
//
// The index is built from the files before any page is rendered, so a page can link to one that is
// loaded after it.

import path from 'node:path';
import { plainText, splitBlocks, takeTimestamp } from './blocks.ts';
import { Issues, isObj, listDirs, readText, readYaml } from './read.ts';
import type { Term } from './types.ts';

export type WikiKind = 'article' | 'chapter' | 'episode' | 'work' | 'show';

export interface WikiPage {
  /** library/slug, fiction/work/chapter, podcasts/show/episode; fiction/work and podcasts/show. */
  key: string;
  url: string;
  kind: WikiKind;
  title: string;
  titleEn: string;
  /** The work or show of a chapter or episode. */
  group?: string;
  /** The blocks of zh.md and en.md, as split for reading (pieces only). */
  zh: string[];
  en: string[];
  dir?: string;
  mediaBase?: string;
}

export interface WikiIndex {
  pages: Map<string, WikiPage>;
  byUrl: Map<string, WikiPage>;
  /** Every name a page answers to (key, slug, titles), lower-cased → the pages with that name. */
  names: Map<string, WikiPage[]>;
  /** Glossary forms (zh, en, variants, id), lower-cased → term. */
  terms: Map<string, Term>;
}

export interface Resolved {
  url: string;
  label: string;
  page?: WikiPage;
  /** The paragraph linked to, 1-based. */
  block?: number;
  term?: Term;
}

const norm = (s: string) => s.trim().toLowerCase();
const BARE_NUMBER = /^[\d.\s]+$/;
const HEADING = /^#{1,6}\s+/;

/** How a page is named in a link: a chapter called only 「1.2」 is 「坠机 1.2」. */
export function pageLabel(p: WikiPage): string {
  return p.group && BARE_NUMBER.test(p.title) ? `${p.group} ${p.title}` : p.title;
}

export function emptyIndex(): WikiIndex {
  return { pages: new Map(), byUrl: new Map(), names: new Map(), terms: new Map() };
}

export function addPage(index: WikiIndex, page: WikiPage) {
  if (index.pages.has(page.key)) return;
  index.pages.set(page.key, page);
  index.byUrl.set(page.url, page);
  const slug = page.key.split('/').pop()!;
  // A chapter called only 「1.2」 is not named 「1.2」: every work has one. It is 「坠机 1.2」.
  const bare = !!page.group && BARE_NUMBER.test(page.title);
  const names = new Set([page.key, pageLabel(page), ...(bare ? [] : [page.title, page.titleEn])].filter(Boolean).map(norm));
  // A bare slug names articles, works and shows; chapter folders (001, 1-2) are not unique enough.
  if (page.kind === 'article' || page.kind === 'work' || page.kind === 'show') names.add(norm(slug));
  if (page.group && !bare) names.add(norm(`${page.group} ${page.title}`));
  for (const n of names) index.names.set(n, [...(index.names.get(n) ?? []), page]);
}

export function addTerms(index: WikiIndex, terms: Term[]) {
  for (const t of terms)
    for (const f of [t.id, t.zh, t.en, ...t.zh_variants, ...t.en_variants]) if (f && !index.terms.has(norm(f))) index.terms.set(norm(f), t);
}

/** Reads titles and blocks of everything under content/ (and examples/), without validating:
 *  the loaders report problems with these files themselves. */
export function buildWikiIndex(bases: string[], glossary: Term[]): WikiIndex {
  const quiet = new Issues();
  const index = emptyIndex();
  const meta = (file: string) => {
    const raw = readYaml(file, quiet);
    return isObj(raw) ? raw : {};
  };
  const text = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  const piece = (dir: string, key: string, kind: WikiKind, group?: string) => {
    const zh = readText(path.join(dir, 'zh.md'));
    if (zh === null) return;
    const m = meta(path.join(dir, 'meta.yaml'));
    const en = readText(path.join(dir, 'en.md'));
    addPage(index, {
      key,
      url: `/${key}/`,
      kind,
      title: text(m.title) || key.split('/').pop()!,
      titleEn: text(m.title_en),
      group,
      zh: splitBlocks(zh),
      en: en === null ? [] : splitBlocks(en),
      dir,
      mediaBase: `/media/${key}/`,
    });
  };
  for (const base of bases) {
    const c = path.join(base, 'content');
    for (const a of listDirs(path.join(c, 'articles'))) piece(path.join(c, 'articles', a), `library/${a}`, 'article');
    for (const [section, file, kind, item] of [
      ['fiction', 'work.yaml', 'work', 'chapter'],
      ['podcasts', 'show.yaml', 'show', 'episode'],
    ] as const) {
      for (const g of listDirs(path.join(c, section))) {
        const m = meta(path.join(c, section, g, file));
        const title = text(m.title) || g;
        addPage(index, { key: `${section}/${g}`, url: `/${section}/${g}/`, kind, title, titleEn: text(m.title_en), zh: [], en: [] });
        for (const it of listDirs(path.join(c, section, g))) piece(path.join(c, section, g, it), `${section}/${g}/${it}`, item, title);
      }
    }
  }
  addTerms(index, glossary);
  return index;
}

/** The text of a heading block, without its #s and inline marks. */
const headingText = (md: string) => plainText(md.replace(HEADING, ''));

/**
 * `目标#锚点|显示文字` → where it leads and what to call it. `self` is the page the link is on, for
 * `[[#小节]]` and `[[#p-3]]`. In an English block (`lang` en) the link is named in English.
 */
export function resolveWikilink(raw: string, index: WikiIndex, self?: string, lang: 'zh' | 'en' = 'zh'): Resolved | { error: string } {
  const bar = raw.indexOf('|');
  const alias = bar >= 0 ? raw.slice(bar + 1).trim() : '';
  const target = (bar >= 0 ? raw.slice(0, bar) : raw).trim();
  const hash = target.indexOf('#');
  const name = (hash >= 0 ? target.slice(0, hash) : target).trim();
  const anchor = hash >= 0 ? target.slice(hash + 1).trim() : '';

  let page: WikiPage | undefined;
  if (!name) {
    page = self ? index.pages.get(self) : undefined;
    if (!page) return { error: `[[${raw}]]：只写锚点时要在正文里使用` };
  } else {
    page = index.pages.get(name.replace(/^\/+|\/+$/g, '')) ?? index.byUrl.get(`/${name.replace(/^\/+|\/+$/g, '')}/`);
    if (!page) {
      const found = [...new Set(index.names.get(norm(name)) ?? [])];
      if (found.length > 1)
        return { error: `[[${raw}]]：「${name}」同时是 ${found.map((p) => p.key).join('、')} 的名字，请改用其中一个路径` };
      page = found[0];
    }
  }
  if (!page) {
    const term = index.terms.get(norm(name));
    if (term) {
      if (anchor) return { error: `[[${raw}]]：术语没有段落，不能带 #${anchor}` };
      return { url: `/glossary/#${term.id}`, label: alias || (lang === 'en' ? term.en : term.zh), term };
    }
    return { error: `[[${raw}]]：没有找到「${name}」。可以写页面路径（如 library/noticing-confusion）、目录名或标题，也可以写术语` };
  }

  const here = page.key === self;
  const name_ = lang === 'en' && page.titleEn ? page.titleEn : pageLabel(page);
  if (!anchor) return { url: page.url, label: alias || name_, page };
  if (!page.zh.length) return { error: `[[${raw}]]：${page.key} 是目录页，没有段落` };
  const count = Math.max(page.zh.length, page.en.length);
  let n: number | undefined;
  const pn = anchor.match(/^p-(\d+)$/);
  if (pn) {
    n = Number(pn[1]);
    if (n < 1 || n > count) return { error: `[[${raw}]]：${page.key} 只有 ${count} 段，没有第 ${n} 段` };
  } else {
    const want = norm(anchor.replace(HEADING, ''));
    const i = page.zh.findIndex((b, k) => (HEADING.test(b) && norm(headingText(b)) === want) || (HEADING.test(page!.en[k] ?? '') && norm(headingText(page!.en[k])) === want));
    if (i < 0) return { error: `[[${raw}]]：${page.key} 没有叫「${anchor}」的小节。段落请写 #p-编号` };
    n = i + 1;
  }
  const blocks = lang === 'en' && page.en.length ? page.en : page.zh;
  const heading = HEADING.test(blocks[n - 1] ?? '') ? headingText(blocks[n - 1]) : '';
  const where = heading || (lang === 'en' ? `paragraph ${n}` : `第 ${n} 段`);
  return { url: `${page.url}#p-${n}`, label: alias || (here ? where : `${name_}${lang === 'en' ? ', ' : ' · '}${where}`), page, block: n };
}

const WIKILINK = /(!?)\[\[([^[\]\n]+?)\]\]/g;
const EMBED = /^!\[\[([^[\]\n]+)\]\]$/;
/** Inline code is left alone: `[[…]]` inside backticks is shown as typed. */
const CODE_SPAN = /(`+)[\s\S]*?\1/g;

const escapeLabel = (s: string) => s.replace(/([\\[\]])/g, '\\$1');

/**
 * Turns every `[[…]]` of a block into an ordinary Markdown link. A link that resolves to nothing
 * becomes its plain words, and `problem` is told why.
 */
export function rewriteWikilinks(md: string, index: WikiIndex, self: string | undefined, problem: (message: string) => void = () => {}, lang: 'zh' | 'en' = 'zh'): string {
  if (!md.includes('[[')) return md;
  const out: string[] = [];
  let last = 0;
  const rewrite = (part: string) =>
    part.replace(WIKILINK, (all, bang: string, inner: string) => {
      if (bang) {
        problem(`${all}：嵌入要单独成段（这一段只写 ${all}）`);
        return all.slice(1);
      }
      const r = resolveWikilink(inner, index, self, lang);
      if ('error' in r) {
        problem(r.error);
        const bar = inner.indexOf('|');
        return bar >= 0 ? inner.slice(bar + 1) : inner;
      }
      return `[${escapeLabel(r.label)}](${r.url})`;
    });
  for (const m of md.matchAll(CODE_SPAN)) {
    out.push(rewrite(md.slice(last, m.index)), m[0]);
    last = m.index! + m[0].length;
  }
  out.push(rewrite(md.slice(last)));
  return out.join('');
}

/** The target of a block that is only `![[…]]`. */
export function embedTarget(md: string): string | null {
  return md.trim().match(EMBED)?.[1] ?? null;
}

export interface Embed {
  page: WikiPage;
  block: number;
  /** The quoted paragraph's Markdown, without footnote marks or a podcast timestamp. */
  markdown: string;
  label: string;
  url: string;
}

/** What `![[目标#p-N]]` quotes, in the language of the block it stands in. */
export function resolveEmbed(inner: string, index: WikiIndex, self: string | undefined, lang: 'zh' | 'en'): Embed | { error: string } {
  const r = resolveWikilink(inner, index, self, lang);
  if ('error' in r) return r;
  if (!r.page || !r.block) return { error: `![[${inner}]]：嵌入要指明段落，如 ![[library/noticing-confusion#p-3]]` };
  if (r.page.key === self) return { error: `![[${inner}]]：不能嵌入本页自己的段落` };
  let md = (lang === 'en' ? r.page.en[r.block - 1] : undefined) ?? r.page.zh[r.block - 1] ?? r.page.en[r.block - 1] ?? '';
  if (embedTarget(md)) return { error: `![[${inner}]]：那一段本身是嵌入，请直接嵌入原处` };
  if (r.page.kind === 'episode') md = takeTimestamp(md).rest;
  md = md.replace(/^\[\^[^\]\s]+\]:[ \t]*/, '').replace(/\[\^[^\]\s]+\](?!:)/g, '');
  return { page: r.page, block: r.block, markdown: md, label: r.label, url: r.url };
}

/** Plain text of a paragraph for a link's hover card: the paragraph a `#p-N` link points at. */
export function blockQuote(page: WikiPage, n: number, lang: 'zh' | 'en', max = 140): string {
  const md = (lang === 'en' ? page.en[n - 1] : undefined) ?? page.zh[n - 1] ?? '';
  const t = plainText(page.kind === 'episode' ? takeTimestamp(md).rest : md).replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2');
  return t.length > max ? `${t.slice(0, max)}…` : t;
}
