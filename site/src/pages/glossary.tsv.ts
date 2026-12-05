import { getSiteData } from '../lib/content/load/index.ts';

// Spreadsheet-friendly export. Leading BOM so Excel opens it as UTF-8.
export function GET() {
  const clean = (s = '') => s.replace(/[\t\r\n]+/g, ' ');
  const rows = [['id', 'en', 'zh', 'zh_variants', 'zh_avoid', 'en_variants', 'kind', 'domain', 'status', 'note']];
  for (const t of getSiteData().glossary)
    rows.push([
      t.id,
      t.en,
      t.zh,
      t.zh_variants.join('; '),
      t.zh_avoid.join('; '),
      t.en_variants.join('; '),
      t.kind,
      t.domain ?? '',
      t.status,
      t.note ?? '',
    ]);
  const body = '﻿' + rows.map((r) => r.map(clean).join('\t')).join('\n') + '\n';
  return new Response(body, { headers: { 'Content-Type': 'text/tab-separated-values; charset=utf-8' } });
}
