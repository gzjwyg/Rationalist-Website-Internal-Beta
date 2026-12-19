import { SITE } from '../config.ts';
import { getSiteData } from '../lib/content/load/index.ts';
import { rss } from '../lib/feed.ts';

// Newest 50 translations of any kind, by the date they were published or updated here.
export function GET() {
  const data = getSiteData();
  const body = rss({ title: SITE.name, link: `${SITE.url}/`, description: SITE.tagline }, [...data.pieces.values()], data, SITE.url);
  return new Response(body, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
}
