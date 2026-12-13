// Loads and validates everything under content/ (and examples/ when asked).

import path from 'node:path';
import { loadDrills } from '../drills.ts';
import { loadGlossary } from '../glossary.ts';
import { buildMatcher } from '../markdown.ts';
import {
  Issues,
  findRoot,
  newestMtime
} from '../read.ts';
import type {
  GuideItem,
  Piece,
  SiteData,
  Term
} from '../types.ts';

import { loadArticles, loadDirectory, loadFaqs, loadShows, loadWorks } from './collections.ts';
import type { Ctx, Source } from './context.ts';
import { loadExams } from './exams.ts';
import { loadGuides, resolveGuideItem } from './guides.ts';
import { loadRights, loadSkills } from './meta.ts';
import { collectSourceLinks } from './sources.ts';
import { buildWikiIndex } from '../wiki.ts';
import { computeBacklinks } from '../backlinks.ts';

export interface LoadOptions {
  root?: string;
  includeExamples?: boolean;
}

export function loadSiteData(options: LoadOptions = {}): SiteData {
  const root = options.root ?? findRoot();
  const issues = new Issues();
  const sources: Source[] = [{ base: root, example: false }];
  if (options.includeExamples) sources.push({ base: path.join(root, 'examples'), example: true });

  const glossary: Term[] = loadGlossary(root, issues);
  const ctx: Ctx = {
    issues,
    zh: buildMatcher(glossary, 'zh'),
    en: buildMatcher(glossary, 'en'),
    rights: loadRights(sources, issues),
    links: collectSourceLinks(sources),
    concepts: new Set(glossary.filter((t) => t.kind === 'term').map((t) => t.id)),
    skills: loadSkills(root, issues),
    wiki: buildWikiIndex(sources.map((s) => s.base), glossary),
  };

  const articles = sources.flatMap((s) => loadArticles(s, ctx));
  const works = sources.flatMap((s) => loadWorks(s, ctx));
  const shows = sources.flatMap((s) => loadShows(s, ctx));
  const directory = sources.flatMap((s) => loadDirectory(s, ctx));
  const faqs = sources.flatMap((s) => loadFaqs(s, ctx));

  const pieces = new Map<string, Piece>();
  for (const p of [...articles, ...works.flatMap((w) => w.chapters), ...shows.flatMap((s) => s.episodes)]) {
    if (pieces.has(p.key)) issues.error(p.dir, `重复的页面 "${p.key}"（content/ 与 examples/ 中有同名目录？）`);
    pieces.set(p.key, p);
  }
  const seenDir = new Set<string>();
  for (const d of directory) {
    if (seenDir.has(d.id)) issues.error(`directory:${d.id}`, `译文索引中重复的 id "${d.id}"`);
    seenDir.add(d.id);
  }

  const partial = {
    articles,
    works,
    shows,
    directory,
    faqs,
    glossary,
    glossaryById: new Map(glossary.map((t) => [t.id, t])),
    rights: ctx.rights,
    pieces,
  };

  const guides = sources
    .flatMap((s) => loadGuides(s, ctx))
    .map(({ guide, refs }) => {
      guide.items = refs.map((r) => resolveGuideItem(r.item, r.where, partial, ctx)).filter((x): x is GuideItem => !!x);
      return guide;
    })
    .sort((a, b) => a.order - b.order);

  articles.sort((a, b) => (b.meta.published ?? '').localeCompare(a.meta.published ?? ''));
  const exams = sources.flatMap((s) => loadExams(s, ctx, pieces)).sort((a, b) => a.level - b.level);
  const skillIds = ctx.skills.map((s) => s.id);
  const drills = sources.flatMap((s) => loadDrills(s.base, s.example, issues, pieces, skillIds));
  for (const g of guides)
    if (g.drill && !drills.some((d) => d.id === g.drill)) issues.error(`guides/${g.slug}.yaml`, `drill "${g.drill}" 不存在（content/drills/ 下没有这个训练）`);

  const backlinks = computeBacklinks([...pieces.values()], guides, [
    ...works.map((w) => ({ url: w.url, title: w.meta.title, items: w.chapters })),
    ...shows.map((s) => ({ url: s.url, title: s.meta.title, items: s.episodes })),
  ]);
  return { ...partial, guides, exams, drills, backlinks, issues: issues.list };
}

// ---- cached access for the site ---------------------------------------------

let cache: { data: SiteData; stamp: number; examples: boolean } | null = null;

function wantExamples(): boolean {
  const v = process.env.RATWEBS_EXAMPLES;
  if (v === '1' || v === 'true') return true;
  if (v === '0' || v === 'false') return false;
  // Default: show examples in `astro dev`, never in a production build.
  return process.env.NODE_ENV !== 'production';
}

/** Used by pages. Reloads in dev when files change; fails the build on errors. */
export function getSiteData(): SiteData {
  const root = findRoot();
  const examples = wantExamples();
  const watched = ['content', 'glossary', 'rights', 'examples'].map((d) => path.join(root, d));
  const stamp = process.env.NODE_ENV === 'production' && cache ? cache.stamp : newestMtime(watched);
  if (cache && cache.stamp === stamp && cache.examples === examples) return cache.data;

  const data = loadSiteData({ root, includeExamples: examples });
  const errors = data.issues.filter((i) => i.level === 'error');
  if (errors.length && process.env.NODE_ENV === 'production' && process.env.RATWEBS_ALLOW_ERRORS !== '1') {
    const lines = errors.map((e) => `  ✗ ${path.relative(root, e.where) || e.where}: ${e.message}`).join('\n');
    throw new Error(`内容检查发现 ${errors.length} 个错误，构建已停止：\n${lines}\n（运行 npm run check:content 查看详情）`);
  }
  for (const e of errors) console.warn(`[content] ${path.relative(root, e.where)}: ${e.message}`);
  cache = { data, stamp, examples };
  return data;
}
