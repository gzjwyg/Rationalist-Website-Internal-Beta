// Block fingerprints of every hosted piece, in order: { "<piece key>": ["<fp of p-1>", …] }.
// The backend reads this after each deploy to re-anchor paragraph comments whose block moved
// (docs/BACKEND.md, comments).

import type { APIRoute } from 'astro';
import { getSiteData } from '../../lib/content/load/index.ts';

export const GET: APIRoute = () => {
  const out: Record<string, string[]> = {};
  for (const p of getSiteData().pieces.values()) out[p.key] = p.blocks.map((b) => b.fp);
  return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
