// Build-time only: turns the site's works into the compact data embedded in /lab/stars/.
// Runs in the page frontmatter, so none of this ships to the browser.

import { ASK } from '../../config.ts';
import type { Work } from '../../lib/content/types.ts';
import type { StarsData, StarsWork } from './types.ts';

function fromWork(w: Work, total: number): StarsWork {
  const chapters = w.chapters
    .filter((c) => typeof c.meta.number === 'number')
    .map((c) => ({ n: c.meta.number!, title: c.meta.title, url: c.url }));
  return {
    key: w.slug,
    spoiler: w.meta.spoiler_key ?? w.slug,
    title: w.meta.title,
    titleEn: w.meta.title_en ?? '',
    url: w.url,
    total: Math.max(total, ...chapters.map((c) => c.n), 1),
    chapters,
  };
}

export function buildStarsData(works: Work[]): StarsData {
  const out: StarsWork[] = [];
  // Works the Ask index knows (HPMOR: 122 chapters) get their full length even if few are translated.
  for (const a of ASK.works) {
    const w = works.find((x) => x.slug === a.key || x.meta.spoiler_key === a.key);
    out.push(
      w
        ? fromWork(w, a.chapters)
        : { key: a.key, spoiler: a.key, title: a.title, titleEn: '', url: '/fiction/', total: a.chapters, chapters: [] },
    );
  }
  for (const w of works) if (!out.some((o) => o.key === w.slug)) out.push(fromWork(w, w.chapters.length));
  return { works: out, fallback: ASK.works[0]?.key ?? out[0]?.key ?? '' };
}
