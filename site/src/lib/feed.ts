// RSS 2.0 for the whole site (/rss.xml) and for one work (/fiction/<work>/rss.xml), so a reader
// can follow a single serial. A chapter is named with its work: 「坠机 · 1.2」, not 「1.2」.

import type { Piece, SiteData } from './content/types.ts';

const xml = (s = '') => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
const when = (p: Piece) => p.meta.updated ?? p.meta.published!;

export function feedTitle(p: Piece, data: SiteData): string {
  const owner =
    p.kind === 'chapter' ? data.works.find((w) => w.chapters.includes(p))?.meta.title
    : p.kind === 'episode' ? data.shows.find((s) => s.episodes.includes(p))?.meta.title
    : undefined;
  return owner && owner !== p.meta.title ? `${owner} · ${p.meta.title}` : p.meta.title;
}

/** The newest pieces first, at most `limit`, as an RSS document. */
export function rss(channel: { title: string; link: string; description: string }, pieces: Piece[], data: SiteData, site: string, limit = 50): string {
  const items = pieces
    .filter((p) => p.meta.published)
    .sort((a, b) => when(b).localeCompare(when(a)))
    .slice(0, limit)
    .map((p) => {
      const link = `${site}${p.url}`;
      const date = new Date(`${when(p)}T00:00:00+08:00`).toUTCString();
      return `<item><title>${xml(feedTitle(p, data))}</title><link>${link}</link><guid>${link}</guid><pubDate>${date}</pubDate><description>${xml(p.meta.summary ?? p.meta.title_en)}</description></item>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${xml(channel.title)}</title><link>${channel.link}</link><description>${xml(channel.description)}</description><language>zh-cn</language>${items}</channel></rss>`;
}
