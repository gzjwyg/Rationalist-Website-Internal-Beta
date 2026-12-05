// Reading progress from the site's own storage (written by src/scripts/reader/index.ts):
// rw:read:<work> is a JSON array of finished chapters, rw:spoiler:<key> the "read up to" level.

import type { ChapterStar, StarsWork } from './types.ts';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem('rw:' + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

/** `demo` fakes chapters 1–20 read, for screenshots only; nothing is written. */
export function readSet(work: StarsWork, demo: boolean): Set<number> {
  if (demo) return new Set(Array.from({ length: Math.min(20, work.total) }, (_, i) => i + 1));
  const list = read<unknown>(`read:${work.key}`, []);
  const set = new Set(Array.isArray(list) ? list.filter((n): n is number => typeof n === 'number') : []);
  const level = Number(read<unknown>(`spoiler:${work.spoiler}`, 0)) || 0;
  for (let n = 1; n <= Math.min(level, work.total); n++) set.add(n);
  return set;
}

export function chapterStars(work: StarsWork, done: Set<number>): ChapterStar[] {
  const byN = new Map(work.chapters.map((c) => [c.n, c]));
  let next = 0;
  for (let n = 1; n <= work.total; n++) if (!done.has(n)) { next = n; break; }
  return Array.from({ length: work.total }, (_, i) => {
    const n = i + 1;
    const c = byN.get(n);
    const state = done.has(n) ? 2 : n === next ? 3 : c ? 1 : 0;
    return { n, title: c?.title ?? null, url: c?.url ?? null, state };
  });
}

export const chLabel = (n: number) => 'CH-' + String(n).padStart(3, '0');
