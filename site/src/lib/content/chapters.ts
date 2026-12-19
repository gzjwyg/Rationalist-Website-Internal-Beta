// A work's table of contents (pages/fiction/[work]/index.astro). A long original chapter can be
// split into reading pages 1.1, 1.2, …; those are listed under their chapter, named 「第 1 节」, and
// the chapter's own name comes from the summary the importer writes for them:
// 「第一章 疯狂投资家“混沌”与阿斯摩蒂斯的女信徒 · 第 2 节（共 9 节）」.

import type { Piece } from './types.ts';

export interface TocRow {
  piece: Piece;
  /** The number column: 「3」, 「1.2」. */
  num: string;
  title: string;
  /** English title, for chapters that have one. */
  en?: string;
}

export interface TocGroup {
  /** The original chapter's name; absent when the work has no split chapters. */
  title?: string;
  /** How many sections the original chapter has, when the summary says (「共 9 节」). */
  total?: number;
  rows: TocRow[];
}

const SECTION = /^(.*?)\s*·\s*第\s*(\d+)\s*节（共\s*(\d+)\s*节）\s*$/;

export function tocGroups(chapters: Piece[]): TocGroup[] {
  const split = (c: Piece) => c.meta.number !== undefined && !Number.isInteger(c.meta.number);
  if (!chapters.some(split))
    return [{ rows: chapters.map((c) => ({ piece: c, num: c.meta.number === undefined ? '' : String(c.meta.number), title: c.meta.title, en: c.meta.title_en })) }];

  const groups: TocGroup[] = [];
  let key: number | undefined;
  for (const c of chapters) {
    const row: TocRow = { piece: c, num: c.meta.number === undefined ? '' : String(c.meta.number), title: c.meta.title, en: c.meta.title_en };
    if (!split(c)) {
      // A whole chapter between split ones: one untitled run, without a heading of its own.
      if (groups.at(-1)?.title !== undefined || !groups.length) groups.push({ rows: [] });
      groups.at(-1)!.rows.push(row);
      key = undefined;
      continue;
    }
    const n = Math.floor(c.meta.number!);
    const m = c.meta.summary?.match(SECTION);
    if (key !== n) {
      key = n;
      groups.push({ title: m?.[1] || `第 ${n} 章`, total: m ? Number(m[3]) : undefined, rows: [] });
    }
    // A titled section keeps its title; a bare 「1.2」 is 「第 2 节」.
    if (/^[\d.\s]+$/.test(c.meta.title)) row.title = `第 ${m?.[2] ?? String(c.meta.number).split('.')[1]} 节`;
    groups.at(-1)!.rows.push(row);
  }
  return groups;
}
