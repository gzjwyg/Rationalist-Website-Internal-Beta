import { SITE } from '../config.ts';
import { getSiteData } from '../lib/content/load/index.ts';

const xml = (s = '') => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

// Newest 50 translations of any kind, by the date they were published here.
export function GET() {
  const pieces = [...getSiteData().pieces.values()]
    .filter((p) => p.meta.published)
    .sort((a, b) => (b.meta.updated ?? b.meta.published!).localeCompare(a.meta.updated ?? a.meta.published!))
    .slice(0, 50);
  const items = pieces
    .map((p) => {
      const link = `${SITE.url}${p.url}`;
      const date = new Date(`${p.meta.updated ?? p.meta.published}T00:00:00+08:00`).toUTCString();
      return `<item><title>${xml(p.meta.title)}</title><link>${link}</link><guid>${link}</guid><pubDate>${date}</pubDate><description>${xml(p.meta.summary ?? p.meta.title_en)}</description></item>`;
    })
    .join('');
  const body = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${xml(SITE.name)}</title><link>${SITE.url}/</link><description>${xml(SITE.tagline)}</description><language>zh-cn</language>${items}</channel></rss>`;
  return new Response(body, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
}
