import { getSiteData } from '../lib/content/load/index.ts';
import { glossaryExport } from '../lib/content/glossary.ts';

export function GET() {
  const body = JSON.stringify({ terms: glossaryExport(getSiteData().glossary) }, null, 2);
  return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
