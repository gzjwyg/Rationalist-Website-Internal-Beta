// /data/pieces.json: every piece's difficulty, skills and length. The backend reads it to compute
// the difficulty bonus for reading XP; /me/ reads it for skill points of pieces read elsewhere
// (docs/PROGRESSION.md#difficulty). `calibration` lists the /lab/ question ids, so the backend can
// ignore calibration events for questions that do not exist. `p`/`m` (published/updated dates),
// `g` (the work or show a chapter or episode belongs to), `w` and `n` (work slug and chapter
// number) feed "since your last visit" on the home page and the guide.

import type { APIRoute } from 'astro';
import { QUESTIONS } from '../../lib/calibration.ts';
import { getSiteData } from '../../lib/content/load/index.ts';

export const GET: APIRoute = () => {
  const data = getSiteData();
  const group = new Map<string, { title: string; work?: string }>();
  for (const w of data.works) for (const c of w.chapters) group.set(c.key, { title: w.meta.title, work: w.slug });
  for (const s of data.shows) for (const e of s.episodes) group.set(e.key, { title: s.meta.title });
  const pieces: Record<string, { t: string; u: string; k: string; d: number; s: string[]; c: number; p: string | null; m: string | null; g?: string; w?: string; n?: number }> = {};
  for (const p of data.pieces.values()) {
    const g = group.get(p.key);
    pieces[p.key] = {
      t: p.meta.title, u: p.url, k: p.kind, d: p.difficulty.d, s: p.skills, c: p.zhChars,
      p: p.meta.published ?? null, m: p.meta.updated ?? null,
      ...(g ? { g: g.title } : {}), ...(g?.work ? { w: g.work, n: p.meta.number } : {}),
    };
  }
  return new Response(JSON.stringify({ version: 1, pieces, calibration: QUESTIONS.map((q) => q.id) }), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
