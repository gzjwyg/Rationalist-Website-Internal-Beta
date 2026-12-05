// The feed's cards: /data/feed/<type>-<n>.json, built from the site data (src/lib/feed.ts). The page
// counts are inlined in the feed's markup (components/Feed.astro).

import type { APIRoute, GetStaticPaths } from 'astro';
import { getSiteData } from '../../../lib/content/load/index.ts';
import { PAGE_SIZE, buildFeed } from '../../../lib/feed.ts';
import type { FeedCard, FeedType } from '../../../lib/feed.ts';

export const getStaticPaths: GetStaticPaths = () => {
  const feed = buildFeed(getSiteData());
  const paths: { params: { file: string }; props: { body: unknown } }[] = [];
  for (const [t, cards] of Object.entries(feed) as [FeedType, FeedCard[]][])
    for (let n = 0; n * PAGE_SIZE < cards.length; n++)
      paths.push({ params: { file: `${t}-${n}` }, props: { body: cards.slice(n * PAGE_SIZE, (n + 1) * PAGE_SIZE) } });
  return paths;
};

export const GET: APIRoute = ({ props }) =>
  new Response(JSON.stringify((props as { body: unknown }).body), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
