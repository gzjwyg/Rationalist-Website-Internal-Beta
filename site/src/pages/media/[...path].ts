// Publishes each piece's img/ folder at /media/<key>/img/… (e.g. /media/library/slug/img/fig-1.png).
// Images live next to the text they belong to (docs/CONTENT_FORMAT.md#images), so this route
// copies them into the build instead of asking the team to maintain public/.

import fs from 'node:fs';
import path from 'node:path';
import type { APIRoute, GetStaticPaths } from 'astro';
import { getSiteData } from '../../lib/content/load/index.ts';
import { IMAGE_TYPES } from '../../lib/content/media.ts';

export const getStaticPaths: GetStaticPaths = () =>
  [...getSiteData().pieces.values()].flatMap((p) =>
    p.images.map((rel) => ({ params: { path: `${p.key}/${rel}` }, props: { file: path.join(p.dir, rel) } })),
  );

export const GET: APIRoute = ({ props }) => {
  const file = (props as { file: string }).file;
  return new Response(fs.readFileSync(file), {
    headers: { 'Content-Type': IMAGE_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream' },
  });
};
