// /data/preview/<page path>.json: what a link preview shows of one piece (lib/preview.ts), e.g.
// /data/preview/library/noticing-confusion.json for /library/noticing-confusion/. Static, one small
// file per piece; scripts/preview.ts fetches it when a reader hovers a link to that page.

import type { APIRoute, GetStaticPaths } from 'astro';
import { getSiteData } from '../../../lib/content/load/index.ts';
import { previewOf } from '../../../lib/preview.ts';

export const getStaticPaths: GetStaticPaths = () => {
  const data = getSiteData();
  return [...data.pieces.values()].map((piece) => ({
    params: { path: piece.url.replace(/^\/+|\/+$/g, '') },
    props: { key: piece.key },
  }));
};

export const GET: APIRoute = ({ props }) => {
  const data = getSiteData();
  const piece = data.pieces.get((props as { key: string }).key)!;
  return new Response(JSON.stringify(previewOf(piece, data)), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
