import type { APIContext } from 'astro';
import { SITE } from '../../../config.ts';
import { getSiteData } from '../../../lib/content/load/index.ts';
import { rss } from '../../../lib/feed.ts';

// One work's chapters, newest first: for following a serial in a feed reader (追更).
export function getStaticPaths() {
  return getSiteData().works.map((w) => ({ params: { work: w.slug } }));
}

export function GET({ params }: APIContext) {
  const data = getSiteData();
  const work = data.works.find((w) => w.slug === params.work)!;
  const body = rss(
    { title: `${work.meta.title} · ${SITE.name}`, link: `${SITE.url}${work.url}`, description: work.meta.description ?? `${work.meta.title} 中文译本` },
    work.chapters,
    data,
    SITE.url,
  );
  return new Response(body, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
}
