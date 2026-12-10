import { checkRights, readDifficulty, readSkills } from './meta.ts';
// Loads and validates everything under content/ (and examples/ when asked).

import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { skillsForTopics } from '../difficulty.ts';
import { renderMarkdown } from '../markdown.ts';
import { LENGTH_LABEL, LENGTH_LIMIT, WORK_LENGTHS, inferSection } from '../shelves.ts';
import {
  SLUG,
  isObj,
  listDirs,
  listFiles,
  num,
  oneOf,
  readText,
  readYaml,
  splitFrontMatter,
  str,
  strList
} from '../read.ts';
import type {
  DirectoryEntry,
  Faq,
  FaqCitation,
  Piece,
  Show,
  Work
} from '../types.ts';

import type { Ctx, Source } from './context.ts';
import { loadPiece } from './piece.ts';

export function slugOk(slug: string, where: string, ctx: Ctx): boolean {
  if (SLUG.test(slug)) return true;
  ctx.issues.error(where, `目录名 "${slug}" 只能用小写字母、数字和连字符（它会成为网址的一部分）`);
  return false;
}

export function loadArticles(src: Source, ctx: Ctx): Piece[] {
  const base = path.join(src.base, 'content', 'articles');
  const out: Piece[] = [];
  for (const slug of listDirs(base)) {
    const dir = path.join(base, slug);
    if (!slugOk(slug, dir, ctx)) continue;
    const p = loadPiece(dir, 'article', `library/${slug}`, `/library/${slug}/`, src.example, ctx);
    if (!p) continue;
    p.meta.section ??= inferSection(p.meta.topics);
    out.push(p);
  }
  return out;
}

export function loadWorks(src: Source, ctx: Ctx): Work[] {
  const base = path.join(src.base, 'content', 'fiction');
  const out: Work[] = [];
  for (const slug of listDirs(base)) {
    const dir = path.join(base, slug);
    if (!slugOk(slug, dir, ctx)) continue;
    const wp = path.join(dir, 'work.yaml');
    const raw = readYaml(wp, ctx.issues);
    if (!isObj(raw)) {
      ctx.issues.error(wp, '缺少或无效的 work.yaml');
      continue;
    }
    const meta = {
      title: str(raw, 'title', wp, ctx.issues, true) ?? slug,
      title_en: str(raw, 'title_en', wp, ctx.issues) ?? '',
      author: str(raw, 'author', wp, ctx.issues),
      source_url: str(raw, 'source_url', wp, ctx.issues),
      rights: str(raw, 'rights', wp, ctx.issues, true) ?? '',
      description: str(raw, 'description', wp, ctx.issues),
      status: oneOf(raw, 'status', ['ongoing', 'complete'] as const, wp, ctx.issues, 'ongoing'),
      length: oneOf(raw, 'length', WORK_LENGTHS, wp, ctx.issues, 'long'),
      spoiler_key: str(raw, 'spoiler_key', wp, ctx.issues) ?? slug,
      topics: strList(raw, 'topics', wp, ctx.issues),
      difficulty: readDifficulty(raw, wp, ctx.issues),
      skills: readSkills(raw, wp, ctx),
    };
    if (raw.length === undefined || raw.length === null || raw.length === '')
      ctx.issues.error(wp, '缺少 "length"：按整部原作的长度填 short（短篇，3 万字以内）、medium（中篇，3 万到 10 万字）或 long（长篇，10 万字以上）');
    checkRights(meta.rights, wp, ctx, true);
    const chapters: Piece[] = [];
    for (const ch of listDirs(dir)) {
      const cdir = path.join(dir, ch);
      if (!slugOk(ch, cdir, ctx)) continue;
      const p = loadPiece(cdir, 'chapter', `fiction/${slug}/${ch}`, `/fiction/${slug}/${ch}/`, src.example, ctx);
      if (!p) continue;
      if (p.meta.number === undefined) {
        const n = Number(ch.replace(/\D/g, ''));
        if (Number.isFinite(n) && ch.match(/\d/)) p.meta.number = n;
        else ctx.issues.error(cdir, '章节需要 number 字段（或用数字作目录名，如 008）');
      }
      if (!p.meta.rights) p.meta.rights = meta.rights;
      // A chapter takes the work's difficulty and skills unless it sets its own.
      if (!p.meta.difficulty && meta.difficulty) p.difficulty = { d: meta.difficulty, by: 'editor', why: [] };
      if (!p.meta.skills) p.skills = meta.skills ?? skillsForTopics([...meta.topics, ...p.meta.topics], ctx.skills);
      chapters.push(p);
    }
    chapters.sort((a, b) => (a.meta.number ?? 0) - (b.meta.number ?? 0));
    const translated = chapters.reduce((n, c) => n + c.zhChars, 0);
    if (translated > LENGTH_LIMIT[meta.length])
      ctx.issues.warn(wp, `已译章节共约 ${translated} 字，超过了${LENGTH_LABEL[meta.length]}的上限，请核对 length`);
    for (let i = 1;i < chapters.length;i++)
      if (chapters[i].meta.number === chapters[i - 1].meta.number)
        ctx.issues.error(chapters[i].dir, `章节编号 ${chapters[i].meta.number} 重复`);
    out.push({ slug, url: `/fiction/${slug}/`, meta, chapters, example: src.example });
  }
  return out;
}

export function loadShows(src: Source, ctx: Ctx): Show[] {
  const base = path.join(src.base, 'content', 'podcasts');
  const out: Show[] = [];
  for (const slug of listDirs(base)) {
    const dir = path.join(base, slug);
    if (!slugOk(slug, dir, ctx)) continue;
    const sp = path.join(dir, 'show.yaml');
    const raw = readYaml(sp, ctx.issues);
    if (!isObj(raw)) {
      ctx.issues.error(sp, '缺少或无效的 show.yaml');
      continue;
    }
    const meta = {
      title: str(raw, 'title', sp, ctx.issues, true) ?? slug,
      title_en: str(raw, 'title_en', sp, ctx.issues) ?? '',
      hosts: strList(raw, 'hosts', sp, ctx.issues),
      source_url: str(raw, 'source_url', sp, ctx.issues),
      rights: str(raw, 'rights', sp, ctx.issues, true) ?? '',
      description: str(raw, 'description', sp, ctx.issues),
    };
    checkRights(meta.rights, sp, ctx, true);
    const episodes: Piece[] = [];
    for (const ep of listDirs(dir)) {
      const edir = path.join(dir, ep);
      if (!slugOk(ep, edir, ctx)) continue;
      const p = loadPiece(edir, 'episode', `podcasts/${slug}/${ep}`, `/podcasts/${slug}/${ep}/`, src.example, ctx);
      if (!p) continue;
      if (!p.meta.rights) p.meta.rights = meta.rights;
      episodes.push(p);
    }
    episodes.sort((a, b) => (b.meta.source_published ?? '').localeCompare(a.meta.source_published ?? ''));
    out.push({ slug, url: `/podcasts/${slug}/`, meta, episodes, example: src.example });
  }
  return out;
}

const DIR_KINDS = ['article', 'fiction', 'podcast', 'book', 'video', 'other'] as const;
const DIR_STATUS = ['complete', 'ongoing', 'partial', 'stalled'] as const;

export function loadDirectory(src: Source, ctx: Ctx): DirectoryEntry[] {
  const base = path.join(src.base, 'content', 'directory');
  const out: DirectoryEntry[] = [];
  for (const file of listFiles(base, '.yaml')) {
    const p = path.join(base, file);
    const data = readYaml(p, ctx.issues);
    if (data === undefined || data === null) continue;
    if (!Array.isArray(data)) {
      ctx.issues.error(p, '译文索引文件应为条目列表');
      continue;
    }
    data.forEach((raw, i) => {
      const where = `${p}#${i + 1}`;
      if (!isObj(raw)) return ctx.issues.error(where, '条目应为对象');
      const id = str(raw, 'id', where, ctx.issues, true);
      const title = str(raw, 'title', where, ctx.issues, true);
      const url = str(raw, 'url', where, ctx.issues, true);
      const platform = str(raw, 'platform', where, ctx.issues, true);
      if (!id || !title || !url || !platform) return;
      out.push({
        id,
        title,
        url,
        platform,
        title_en: str(raw, 'title_en', where, ctx.issues),
        author: str(raw, 'author', where, ctx.issues),
        translator: str(raw, 'translator', where, ctx.issues),
        source_url: str(raw, 'source_url', where, ctx.issues),
        kind: oneOf(raw, 'kind', DIR_KINDS, where, ctx.issues, 'article'),
        coverage: str(raw, 'coverage', where, ctx.issues),
        status: oneOf(raw, 'status', DIR_STATUS, where, ctx.issues, 'complete'),
        note: str(raw, 'note', where, ctx.issues),
        added: str(raw, 'added', where, ctx.issues),
        example: src.example,
      });
    });
  }
  return out;
}

export function loadFaqs(src: Source, ctx: Ctx): Faq[] {
  const base = path.join(src.base, 'content', 'faq');
  const out: Faq[] = [];
  for (const file of listFiles(base, '.md')) {
    const p = path.join(base, file);
    const slug = file.replace(/\.md$/, '');
    if (!slugOk(slug, p, ctx)) continue;
    const fm = splitFrontMatter(readText(p) ?? '');
    if (!fm) {
      ctx.issues.error(p, 'FAQ 文件需要 --- 包围的头部字段');
      continue;
    }
    let raw: unknown;
    try {
      raw = parseYaml(fm.data);
    } catch (e) {
      ctx.issues.error(p, `头部 YAML 解析失败：${(e as Error).message}`);
      continue;
    }
    if (!isObj(raw)) continue;
    const citations: FaqCitation[] = [];
    if (Array.isArray(raw.citations))
      for (const c of raw.citations)
        if (isObj(c) && typeof c.title === 'string')
          citations.push({
            title: c.title,
            url: typeof c.url === 'string' ? c.url : undefined,
            local_url: typeof c.local_url === 'string' ? c.local_url : undefined,
            chapter: typeof c.chapter === 'number' ? c.chapter : undefined,
            quote_en: typeof c.quote_en === 'string' ? c.quote_en : undefined,
            quote_zh: typeof c.quote_zh === 'string' ? c.quote_zh : undefined,
          });
    out.push({
      slug,
      url: `/ask/faq/${slug}/`,
      question: str(raw, 'question', p, ctx.issues, true) ?? slug,
      scope: oneOf(raw, 'scope', ['hpmor', 'library', 'all'] as const, p, ctx.issues, 'all'),
      work: str(raw, 'work', p, ctx.issues),
      max_chapter: num(raw, 'max_chapter', p, ctx.issues),
      citations,
      reviewed_by: strList(raw, 'reviewed_by', p, ctx.issues),
      date: str(raw, 'date', p, ctx.issues),
      html: renderMarkdown(fm.body),
      example: src.example,
    });
  }
  return out;
}
