// Build-time only: the evidence field embedded in /lab/core/. Every point is a real thing the
// site has (articles, chapters, episodes, FAQs, directory entries, glossary terms) or an HPMOR
// chapter the Ask index covers. Runs in the page frontmatter; none of this ships as code.

import type { SiteData } from '../../lib/content/types.ts';
import type { CoreData, EvItem } from './types.ts';

export function buildCoreData(site: SiteData, chapters: number): CoreData {
  const items: EvItem[] = [];
  for (let c = 1; c <= chapters; c++) items.push({ k: 'hpmor', t: `HPMOR 第 ${c} 章`, u: '/fiction/', c });
  for (const a of site.articles) items.push({ k: 'article', t: a.meta.title, u: a.url });
  for (const w of site.works) for (const p of w.chapters) items.push({ k: 'fiction', t: `${w.meta.title} · ${p.meta.title}`, u: p.url });
  for (const s of site.shows) for (const e of s.episodes) items.push({ k: 'podcast', t: e.meta.title, u: e.url });
  for (const f of site.faqs) items.push({ k: 'faq', t: f.question, u: f.url });
  for (const d of site.directory) items.push({ k: 'directory', t: d.title, u: d.url });
  const site_n = items.length - chapters;
  for (const t of site.glossary) items.push({ k: 'term', t: t.zh, u: '/glossary/' });
  return { items, chapters, counts: { site: site_n, terms: site.glossary.length, hpmor: chapters } };
}
