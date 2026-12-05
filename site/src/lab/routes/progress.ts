// Which stations this browser has finished. Reads the site's own keys only (src/scripts/store.ts);
// the threshold matches src/lab/pass/record.ts: a piece is finished at 90% of its blocks.

import type { RStation } from './data.ts';

const FINISHED = 0.9;

function siteLoad<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem('rw:' + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function visitedSet(stations: RStation[]): Set<string> {
  const progress = siteLoad<Record<string, { block: number; total: number }>>('progress', {});
  const done = (url: string) => {
    const p = progress[url];
    return !!p && p.total > 0 && p.block >= Math.ceil(p.total * FINISHED);
  };
  const read = (work: string) => new Set(siteLoad<number[]>(`read:${work}`, []));
  const out = new Set<string>();
  for (const s of stations) {
    const p = s.prog;
    if (!p) continue;
    const ok =
      p.t === 'url' ? done(p.url)
      : p.t === 'chapter' ? read(p.work).has(p.n) || done(p.url)
      : p.t === 'work' ? p.chapters.length > 0 && p.chapters.every((n) => read(p.work).has(n))
      : p.urls.length > 0 && p.urls.every(done);
    if (ok) out.add(s.id);
  }
  return out;
}
