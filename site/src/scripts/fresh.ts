// 「自你上次来访」 (docs/FROM_NOBODY.md § 3.3): what is new since the reader's previous visit day,
// from /data/pieces.json and what this browser has recorded. Shown on the home page and as one of
// the guide's hints.
//
// - new chapters of a work the reader has started (one line per work);
// - new articles and episodes the reader hasn't read;
// - translations the reader has read that were updated since.
// Dates in content are days, so "since" includes the previous visit day itself: something
// published later that day is shown again rather than missed.

import { readChapters } from './store.ts';
import { hasRead, localFacts } from './progress.ts';
import { dayOf } from '../lib/progression.ts';

interface Row {
  t: string;
  u: string;
  k: 'article' | 'chapter' | 'episode';
  p: string | null;
  m: string | null;
  g?: string;
  w?: string;
  n?: number;
}

export interface Fresh {
  href: string;
  title: string;
  note: string;
}

/** The last day before today on which the reader came, or null on their first day. */
export function previousVisit(): string | null {
  const today = dayOf();
  const days = [...new Set(localFacts().days)].filter((d) => d < today).sort();
  return days.at(-1) ?? null;
}

let rows: Promise<Record<string, Row>> | null = null;
function pieces(): Promise<Record<string, Row>> {
  rows ??= fetch('/data/pieces.json')
    .then((r) => {
      if (!r.ok) throw new Error(`/data/pieces.json: HTTP ${r.status}`);
      return r.json() as Promise<{ pieces: Record<string, Row> }>;
    })
    .then((j) => j.pieces);
  return rows;
}

export async function freshSince(since: string): Promise<Fresh[]> {
  const all = Object.entries(await pieces());
  const works = new Map<string, { title: string; first: Row; count: number }>();
  const added: Row[] = [];
  const updated: Row[] = [];
  for (const [key, r] of all) {
    const isNew = !!r.p && r.p >= since;
    if (r.w) {
      // Chapters count only for works the reader has started.
      if (!isNew || !readChapters(r.w).size || readChapters(r.w).has(r.n ?? -1)) continue;
      const w = works.get(r.w);
      if (!w) works.set(r.w, { title: r.g ?? r.t, first: r, count: 1 });
      else {
        w.count++;
        if ((r.n ?? 0) < (w.first.n ?? 0)) w.first = r;
      }
    } else if (isNew && !hasRead(key)) added.push(r);
    else if (!isNew && !!r.m && r.m >= since && hasRead(key)) updated.push(r);
  }
  const newest = (a: Row, b: Row) => (b.p ?? '').localeCompare(a.p ?? '') || a.t.localeCompare(b.t);
  return [
    ...[...works.values()].map((w) => ({
      href: w.first.u,
      title: `《${w.title}》`,
      note: w.count > 1 ? `新增 ${w.count} 章，从第 ${w.first.n} 章读起` : `新增第 ${w.first.n} 章`,
    })),
    ...added.sort(newest).map((r) => ({ href: r.u, title: r.t, note: r.k === 'episode' ? `播客《${r.g ?? ''}》新的一期` : '新文章' })),
    ...updated.sort((a, b) => (b.m ?? '').localeCompare(a.m ?? '')).map((r) => ({ href: r.u, title: r.t, note: '你读过，译文有更新' })),
  ];
}
