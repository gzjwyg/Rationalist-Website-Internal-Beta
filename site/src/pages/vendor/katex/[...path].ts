// The KaTeX stylesheet and its woff2 fonts, served from our own domain (no CDN). Formulas are
// rendered to HTML at build time; pages with math link /vendor/katex/katex.min.css.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { APIRoute, GetStaticPaths } from 'astro';

const dist = path.dirname(createRequire(import.meta.url).resolve('katex/dist/katex.min.css'));

export const getStaticPaths: GetStaticPaths = () => [
  { params: { path: 'katex.min.css' } },
  ...fs
    .readdirSync(path.join(dist, 'fonts'))
    .filter((f) => f.endsWith('.woff2'))
    .map((f) => ({ params: { path: `fonts/${f}` } })),
];

export const GET: APIRoute = ({ params }) => {
  const rel = String(params.path);
  const type = rel.endsWith('.css') ? 'text/css; charset=utf-8' : 'font/woff2';
  return new Response(fs.readFileSync(path.join(dist, rel)), { headers: { 'Content-Type': type } });
};
