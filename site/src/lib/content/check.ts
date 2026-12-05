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
