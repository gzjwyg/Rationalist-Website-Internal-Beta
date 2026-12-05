// Build-time only: the compact content list the pass needs to turn localStorage into a record.
// Runs in the page frontmatter, so only the JSON it returns ships to the browser.

import type { SiteData } from '../../lib/content/types.ts';

export interface PassContent {
  articles: { url: string; title: string }[];
  works: { slug: string; url: string; title: string; chapters: number }[];
  shows: { slug: string; url: string; title: string; episodes: { url: string; title: string }[] }[];
}

export function buildPassContent(site: SiteData): PassContent {
  return {
    articles: site.articles.map((a) => ({ url: a.url, title: a.meta.title })),
    works: site.works.map((w) => ({ slug: w.slug, url: w.url, title: w.meta.title, chapters: w.chapters.length })),
    shows: site.shows.map((s) => ({
      slug: s.slug,
      url: s.url,
      title: s.meta.title,
      episodes: s.episodes.map((e) => ({ url: e.url, title: e.meta.title })),
    })),
  };
}
