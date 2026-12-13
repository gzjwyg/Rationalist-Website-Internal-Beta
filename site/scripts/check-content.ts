// npm run check:content [-- --with-examples] [-- --verbose]
// Validates content/, glossary/ and rights/. Exits 1 if there are errors.

import path from 'node:path';
import { loadSiteData } from '../src/lib/content/load/index.ts';
import { glossaryConsistency, glossaryStats, linkConsistency } from '../src/lib/content/check.ts';
import { findRoot } from '../src/lib/content/read.ts';
import type { Issue } from '../src/lib/content/types.ts';

const args = new Set(process.argv.slice(2));
const verbose = args.has('--verbose');
const root = findRoot();
const data = loadSiteData({ root, includeExamples: args.has('--with-examples') });
const issues: Issue[] = [...data.issues, ...glossaryConsistency(data), ...linkConsistency(data)];

const icon = { error: '✗', warning: '!', info: '·' } as const;
const shown = issues.filter((i) => verbose || i.level !== 'info');
for (const i of shown) console.log(`${icon[i.level]} ${path.relative(root, i.where) || i.where}: ${i.message}`);

const count = (l: Issue['level']) => issues.filter((i) => i.level === l).length;
const g = glossaryStats(data.glossary);
console.log(
  `\n文章 ${data.articles.length} · 作品 ${data.works.length}（章节 ${data.works.reduce((n, w) => n + w.chapters.length, 0)}）` +
    ` · 播客 ${data.shows.length}（单集 ${data.shows.reduce((n, s) => n + s.episodes.length, 0)}）` +
    ` · 阅读指南 ${data.guides.length} · 译文索引 ${data.directory.length} · FAQ ${data.faqs.length}`,
);
console.log(`术语 ${g.total}（${Object.entries(g.byStatus).map(([k, v]) => `${k} ${v}`).join(', ')}）`);
console.log(`错误 ${count('error')} · 警告 ${count('warning')} · 提示 ${count('info')}${verbose ? '' : '（--verbose 显示提示）'}`);
process.exit(count('error') ? 1 : 0);
