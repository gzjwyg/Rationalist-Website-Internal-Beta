// 反向链接, as in Obsidian: for every page, the places that link to it, each with the words around
// the link, so a reader can see why the other page points here before going there. Found in the
// rendered paragraphs (so `[[…]]`, ordinary links and links mapped from an original's URL all count),
// translator's notes and reading guides.

import type { Backlink, Guide, Piece } from './types.ts';

const ANCHOR = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;
const HREF = /\bhref="([^"]*)"/;
const AROUND = 36;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };

/** Text of an HTML fragment: no tags, footnote numbers or formula markup; entities decoded. */
export function htmlText(html: string): string {
  return html
    .replace(/<sup class="fnref">[\s\S]*?<\/sup>/g, '')
    .replace(/<annotation[\s\S]*?<\/annotation>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e])
    .replace(/\s+/g, ' ');
}

const STOP = /[。！？；!?]/;
/** The words before a link: from the start of its sentence when that is near, else the last few. */
function tail(s: string): string {
  let start = -1;
  for (let i = s.length - 1; i >= Math.max(0, s.length - AROUND * 2); i--)
    if (STOP.test(s[i])) {
      start = i + 1;
      break;
    }
  if (start < 0 && s.length <= AROUND * 2) start = 0;
  return (start >= 0 ? s.slice(start) : '…' + s.slice(-AROUND)).trimStart();
}
/** The words after a link: to the end of its sentence when that is near, else the next few. */
function head(s: string): string {
  const end = s.slice(0, AROUND * 2).search(STOP);
  return (end >= 0 ? s.slice(0, end + 1) : s.length > AROUND ? s.slice(0, AROUND) + '…' : s).trimEnd();
}

/** A work or a show: its page can be linked to, and its chapters or episodes are named after it. */
export interface Series {
  url: string;
  title: string;
  items: Piece[];
}

/**
 * Page URL → backlinks. A page's links to itself are left out, and one paragraph counts once per
 * page it links to.
 */
export function computeBacklinks(pieces: Piece[], guides: Guide[], series: Series[] = []): Map<string, Backlink[]> {
  const group = new Map<string, string>();
  for (const s of series) for (const it of s.items) group.set(it.url, s.title);
  const targets = new Set([...pieces.map((p) => p.url), ...series.map((s) => s.url)]);
  const out = new Map<string, Backlink[]>();
  const seen = new Set<string>();
  const add = (url: string, b: Backlink) => {
    const key = `${url}|${b.from.url}|${b.n ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.set(url, [...(out.get(url) ?? []), b]);
  };
  const scan = (p: Piece, html: string, n: number, from: Backlink['from']) => {
    for (const m of html.matchAll(ANCHOR)) {
      const href = m[1].match(HREF)?.[1];
      if (!href || !href.startsWith('/')) continue;
      const [path, hash = ''] = href.split('#');
      if (!targets.has(path) || path === p.url) continue;
      const to = Number(hash.match(/^p-(\d+)$/)?.[1]) || undefined;
      if (/\bdata-embed\b/.test(m[1])) {
        // The quote itself is the context: the figure holding this link starts with it.
        const fig = html.lastIndexOf('<figure class="quote-embed">', m.index);
        const quoted = fig >= 0 ? htmlText(html.slice(fig, m.index)) : '';
        add(path, { from, n, to, before: '', text: '', after: head(quoted.trim()), embed: true });
        continue;
      }
      add(path, {
        from,
        n,
        to,
        before: tail(htmlText(html.slice(0, m.index))),
        text: htmlText(m[2]).trim(),
        after: head(htmlText(html.slice(m.index! + m[0].length))),
      });
    }
  };

  for (const p of pieces) {
    const from: Backlink['from'] = { url: p.url, title: p.meta.title, kind: p.kind, ...(group.has(p.url) ? { group: group.get(p.url) } : {}) };
    for (const b of p.blocks) if (b.zhHtml) scan(p, b.zhHtml, b.n, from);
    for (const note of p.notes) scan(p, note.html, note.block, from);
  }
  for (const g of guides)
    for (const item of g.items)
      if (!item.external && targets.has(item.url))
        add(item.url, { from: { url: g.url, title: g.title, kind: 'guide' }, before: '', text: '', after: item.note ?? '' });

  // Text links first, by the linking page's title; then the reading guides.
  for (const list of out.values())
    list.sort((a, b) => Number(a.from.kind === 'guide') - Number(b.from.kind === 'guide') || a.from.title.localeCompare(b.from.title, 'zh') || (a.n ?? 0) - (b.n ?? 0));
  return out;
}
