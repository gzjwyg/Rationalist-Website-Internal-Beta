// Character icons, one file per picture for the whole site (lib/content/media.ts, avatarUrl):
// /media/avatars/<sha-256 prefix>.<160|320>.webp. The name changes whenever the picture does.

import type { APIRoute, GetStaticPaths } from 'astro';
import { getSiteData } from '../../../lib/content/load/index.ts';
import { avatarFiles } from '../../../lib/content/media.ts';

type Props = { render: () => Promise<Buffer> | Buffer; type: string };

export const getStaticPaths: GetStaticPaths = () => {
  getSiteData(); // rendering the pieces registers their icons
  return avatarFiles().map((f) => ({ params: { file: f.name }, props: { render: f.render, type: f.type } }));
};

export const GET: APIRoute = async ({ props }) => {
  const { render, type } = props as Props;
  return new Response(new Uint8Array(await render()), { headers: { 'Content-Type': type } });
};
