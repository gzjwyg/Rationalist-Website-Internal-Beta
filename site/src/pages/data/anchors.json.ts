// Block fingerprints of every hosted piece, in order: { "<piece key>": ["<fp of p-1>", …] }.
// Feedback on a paragraph is stored with its block (p-N) and fingerprint (data-fp); after each
// deploy the backend reads this to re-anchor feedback whose block moved (docs/BACKEND_PLAN.md).

import type { APIRoute } from 'astro';
import { getSiteData } from '../../lib/content/load/index.ts';

export const GET: APIRoute = () => {
  const out: Record<string, string[]> = {};
  for (const p of getSiteData().pieces.values()) out[p.key] = p.blocks.map((b) => b.fp);
  return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
