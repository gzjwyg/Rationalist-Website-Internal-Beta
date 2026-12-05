// "下一关": what to read after a piece, chosen at build time and filtered in the browser by what the
// reader has already finished (scripts/settle.ts). In order: the next chapter, the next item of a
// reading guide that includes this piece, then pieces training the same skills at the same
// difficulty or one step harder.

import type { Piece, SiteData } from './content/types.ts';
import { skillById } from './progression.ts';

export interface NextItem {
  key: string;
  url: string;
  title: string;
  d: number;
  skills: string[];
  why: string;
}

const item = (p: Piece, why: string): NextItem => ({ key: p.key, url: p.url, title: p.meta.title, d: p.difficulty.d, skills: p.skills, why });

export function nextUp(piece: Piece, data: SiteData, max = 6): NextItem[] {
  const out: NextItem[] = [];
  const add = (p: Piece | undefined, why: string) => {
    if (p && p.key !== piece.key && !out.some((x) => x.key === p.key)) out.push(item(p, why));
  };

  if (piece.kind === 'chapter') {
    const work = data.works.find((w) => w.chapters.includes(piece));
    const i = work?.chapters.indexOf(piece) ?? -1;
    if (work && i >= 0) add(work.chapters[i + 1], '下一章');
  }
  for (const g of data.guides) {
    const i = g.items.findIndex((x) => x.pieceKey === piece.key);
    const next = i >= 0 ? g.items.slice(i + 1).find((x) => x.pieceKey) : undefined;
    if (next) add(data.pieces.get(next.pieceKey!), `阅读指南《${g.title}》的下一篇`);
  }

  const d = piece.difficulty.d;
  const shared = (p: Piece) => p.skills.filter((s) => piece.skills.includes(s));
  const peers = [...data.pieces.values()]
    .filter((p) => p.kind !== 'chapter' && shared(p).length && (p.difficulty.d === d || p.difficulty.d === d + 1))
    .sort((a, b) => shared(b).length - shared(a).length || a.difficulty.d - b.difficulty.d || (b.meta.published ?? '').localeCompare(a.meta.published ?? ''));
  for (const p of peers) {
    if (out.length >= max) break;
    const s = skillById.get(shared(p)[0]);
    add(p, p.difficulty.d > d ? `「${s?.zh}」进阶一步` : `同样训练「${s?.zh}」`);
  }
  return out.slice(0, max);
}
