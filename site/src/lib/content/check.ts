// Extra checks that are too slow or too noisy for every page render; run by
// `npm run check:content` after the proofreading workflow exports new files.

import type { Issue, Piece, SiteData, Term } from './types.ts';

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * For each glossary term found in an English block, check the Chinese block:
 * - uses zh or an accepted zh_variant → fine
 * - uses a zh_avoid rendering → warning (non-standard)
 * - uses none of them → info (may be paraphrased; only shown with --verbose)
 */
export function glossaryConsistency(data: SiteData): Issue[] {
  const issues: Issue[] = [];
  const terms = data.glossary.filter((t) => t.kind !== 'title');
  const patterns = terms.map((t) => ({
    term: t,
    en: new RegExp(
      `(?<![\\p{L}\\p{N}])(?:${[t.en, ...t.en_variants].map(escapeRegex).join('|')})(?![\\p{L}\\p{N}])`,
      'iu',
    ),
  }));
  const check = (piece: Piece) => {
    for (const b of piece.blocks) {
      if (!b.enText || !b.zhText) continue;
      for (const { term, en } of patterns) {
        if (!en.test(b.enText)) continue;
        if ([term.zh, ...term.zh_variants].some((v) => b.zhText.includes(v))) continue;
        const avoided = term.zh_avoid.find((v) => b.zhText.includes(v));
        const where = `${piece.dir} #${b.id}`;
        if (avoided)
          issues.push({ level: 'warning', where, message: `"${term.en}" 译作「${avoided}」，本站标准译法是「${term.zh}」` });
        else issues.push({ level: 'info', where, message: `"${term.en}" 未见标准译法「${term.zh}」（可能是意译）` });
      }
    }
  };
  data.pieces.forEach(check);
  return issues;
}

export function glossaryStats(terms: Term[]) {
  const by = (k: (t: Term) => string) =>
    terms.reduce<Record<string, number>>((acc, t) => ((acc[k(t)] = (acc[k(t)] ?? 0) + 1), acc), {});
  return { total: terms.length, byKind: by((t) => t.kind), byStatus: by((t) => t.status) };
}

const LOCAL_HREF = /<a\b[^>]*\bhref="(\/(?:library|fiction|podcasts)\/[^"#]*)[^"]*"/g;
const localLinks = (html: string | null) => new Set([...(html ?? '').matchAll(LOCAL_HREF)].map((m) => m[1]));

/**
 * Links between pages (双链 and ordinary links alike):
 * - the English block links to a page of this site and the Chinese block does not → warning: the
 *   translation lost a link the original has;
 * - a block names another piece by its title without linking to it → info (Obsidian's "unlinked
 *   mentions"). Only the original decides whether a link belongs there.
 */
export function linkConsistency(data: SiteData): Issue[] {
  const issues: Issue[] = [];
  const titleOf = new Map<string, string>();
  for (const p of data.pieces.values()) titleOf.set(p.url, p.meta.title);
  for (const w of data.works) titleOf.set(w.url, w.meta.title);
  for (const s of data.shows) titleOf.set(s.url, s.meta.title);
  // Titles worth looking for: not a bare number (「1.2」), not too short to be a real mention.
  const named = [...data.pieces.values()].filter((p) => !/^[\d.\s]+$/.test(p.meta.title) && [...p.meta.title].length >= 4);
  for (const piece of data.pieces.values()) {
    for (const b of piece.blocks) {
      const where = `${piece.dir} #${b.id}`;
      const zh = localLinks(b.zhHtml);
      for (const url of localLinks(b.enHtml))
        if (url !== piece.url && !zh.has(url))
          issues.push({ level: 'warning', where, message: `英文原文这里链接到《${titleOf.get(url) ?? url}》，译文里没有这个链接。请对照原文补上，可写 [[${url.replace(/^\/|\/$/g, '')}]]` });
      for (const other of named)
        if (other !== piece && b.zhText.includes(other.meta.title) && !zh.has(other.url))
          issues.push({ level: 'info', where, message: `提到「${other.meta.title}」但没有链接。原文这里有链接的话，可写成 [[${other.key}]]` });
    }
  }
  return issues;
}
