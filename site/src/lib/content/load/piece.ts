import { validatePathMetadata } from '../path-tags.ts';
// Loads and validates everything under content/ (and examples/ when asked).

import { createHash } from 'node:crypto';
import path from 'node:path';
import { countCjk, plainText, splitBlocks, takeTimestamp } from '../blocks.ts';
import type { DifficultyInfo } from '../difficulty.ts';
import { estimateDifficulty, skillsForTopics } from '../difficulty.ts';
import type { PieceKind } from '../kinds.ts';
import type { MarkState } from '../markdown.ts';
import { renderMarkdown } from '../markdown.ts';
import { largerAvatar, listImages } from '../media.ts';
import type { PostHead } from '../post.ts';
import { parsePostHead } from '../post.ts';
import {
  isObj,
  num,
  oneOf,
  readText,
  readYaml,
  str
} from '../read.ts';
import type { RichContext } from '../rich.ts';
import { footnoteDefinition } from '../rich.ts';
import { embedTarget, resolveEmbed, rewriteWikilinks } from '../wiki.ts';
import type {
  Block,
  Note,
  Piece
} from '../types.ts';

import type { Ctx } from './context.ts';
import { checkRights, readMeta } from './meta.ts';

function loadNotes(dir: string, key: string, blockCount: number, ctx: Ctx): Note[] {
  const p = path.join(dir, 'notes.yaml');
  const data = readYaml(p, ctx.issues);
  if (data === undefined || data === null) return [];
  if (!Array.isArray(data)) {
    ctx.issues.error(p, 'notes.yaml 应为条目列表');
    return [];
  }
  const notes: Note[] = [];
  data.forEach((raw, i) => {
    const where = `${p}#${i + 1}`;
    if (!isObj(raw)) return ctx.issues.error(where, '条目应为对象');
    const block = num(raw, 'block', where, ctx.issues);
    const body = str(raw, 'body', where, ctx.issues, true);
    if (block === undefined) return ctx.issues.error(where, '缺少字段 "block"（注释所在段落编号）');
    if (block < 1 || block > blockCount) return ctx.issues.error(where, `段落编号 ${block} 超出范围（共 ${blockCount} 段）`);
    const links: { title: string; href: string }[] = [];
    if (Array.isArray(raw.links))
      for (const l of raw.links)
        if (isObj(l) && typeof l.href === 'string') links.push({ href: l.href, title: String(l.title ?? l.href) });
    // Notes can use 双链 too: 「另见 [[library/noticing-confusion]]」.
    const problems: { level: 'error' | 'warning'; message: string }[] = [];
    const html = renderMarkdown(body ?? '', undefined, undefined, { links: ctx.links, problems, wiki: { index: ctx.wiki, self: key, lang: 'zh' } });
    for (const pr of problems) (pr.level === 'error' ? ctx.issues.error : ctx.issues.warn).call(ctx.issues, where, pr.message);
    notes.push({
      block,
      kind: oneOf(raw, 'kind', ['concept', 'translator'] as const, where, ctx.issues, 'concept'),
      title: str(raw, 'title', where, ctx.issues),
      html,
      links,
    });
  });
  return notes.sort((a, b) => a.block - b.block);
}

export function loadPiece(
  dir: string,
  kind: PieceKind,
  key: string,
  url: string,
  example: boolean,
  ctx: Ctx,
): Piece | null {
  const { issues } = ctx;
  const metaPath = path.join(dir, 'meta.yaml');
  const raw = readYaml(metaPath, issues);
  if (!isObj(raw)) {
    issues.error(metaPath, '缺少或无效的 meta.yaml');
    return null;
  }
  try { validatePathMetadata(raw); }
  catch (error) { issues.error(metaPath, (error as Error).message); return null; }
  const meta = readMeta(raw, metaPath, ctx);
  checkRights(meta.rights, metaPath, ctx, true);
  if (kind === 'episode' && !meta.audio_url) issues.warn(metaPath, '播客单集没有 audio_url，将不显示播放器');

  const zhMd = readText(path.join(dir, 'zh.md'));
  const enMd = readText(path.join(dir, 'en.md'));
  if (zhMd === null) {
    issues.error(dir, '缺少 zh.md');
    return null;
  }
  const zhParts = splitBlocks(zhMd);
  const enParts = enMd === null ? [] : splitBlocks(enMd);
  if (enMd !== null && zhParts.length !== enParts.length)
    issues.error(dir, `段落数不一致：zh.md ${zhParts.length} 段，en.md ${enParts.length} 段。对照阅读需要逐段对齐。`);

  // Footnote definitions are whole blocks (`[^label]: …`), numbered in the order they are defined.
  const zhDefs = zhParts.map(footnoteDefinition);
  const enDefs = enParts.map(footnoteDefinition);
  const footnotes = new Map<string, number>();
  for (let i = 0;i < Math.max(zhParts.length, enParts.length);i++) {
    const z = zhDefs[i];
    const e = enDefs[i];
    if (enMd !== null && i < zhParts.length && i < enParts.length && (z?.label ?? null) !== (e?.label ?? null))
      issues.error(dir, `第 ${i + 1} 段：zh.md 与 en.md 的脚注定义不对应（${z ? `[^${z.label}]` : '正文'} / ${e ? `[^${e.label}]` : '正文'}）`);
    const d = z ?? e;
    if (d && !footnotes.has(d.label)) footnotes.set(d.label, footnotes.size + 1);
  }
  const rich: RichContext = {
    mediaBase: `/media/${key}/`,
    dir,
    links: ctx.links,
    footnotes,
    footnotesUsed: new Set(),
    problems: [],
    math: { used: false },
  };

  const state: MarkState = { seen: new Set(), used: new Set() };
  // The paragraph where each glossary term is first marked, for the glossary's 「出现在」 list.
  const termAt: Record<string, number> = {};
  // Plain text of a block as readers see it: 双链 as their words, an embed as the quoted paragraph.
  const textOf = (md: string, lang: 'zh' | 'en') => {
    const target = embedTarget(md);
    if (target) {
      const e = resolveEmbed(target, ctx.wiki, key, lang);
      return plainText('error' in e ? md : e.markdown);
    }
    return plainText(rewriteWikilinks(md, ctx.wiki, key, undefined, lang));
  };
  const count = Math.max(zhParts.length, enParts.length);
  const blocks: Block[] = [];
  const heads = new Map<number, PostHead>();
  let zhChars = 0;
  for (let i = 0;i < count;i++) {
    let zh = zhParts[i];
    let en = enParts[i];
    let start: number | undefined;
    if (kind === 'episode') {
      if (en !== undefined) {
        const t = takeTimestamp(en);
        en = t.rest;
        start = t.start;
      }
      if (zh !== undefined) {
        const t = takeTimestamp(zh);
        zh = t.rest;
        start ??= t.start;
      }
    }
    const def = zhDefs[i] ?? enDefs[i];
    if (zhDefs[i]) zh = zhDefs[i]!.body;
    if (enDefs[i]) en = enDefs[i]!.body;
    // A block that is the same in both languages (a formula, an untranslated quote, an image
    // without caption) is rendered once.
    const same = zh !== undefined && en !== undefined && zh.trim() === en.trim();
    // A post header is a byline, not text: it is not counted, and names in it do not use up the
    // first mark of a glossary term.
    const zhHead = zh && !def ? parsePostHead(zh) : null;
    const enHead = en && !def ? parsePostHead(en) : null;
    const head = zhHead ?? enHead;
    const zhText = zh ? textOf(zh, 'zh') : '';
    if (!def && !head) zhChars += countCjk(zhText);
    const render = (md: string, h: PostHead | null, matcher: typeof ctx.zh, lang: 'zh' | 'en') => {
      rich.post = h ?? undefined;
      rich.wiki = { index: ctx.wiki, self: key, lang };
      const known = state.used.size;
      try { return renderMarkdown(md, h ? undefined : matcher, state, rich); }
      finally {
        rich.post = undefined;
        for (const id of [...state.used].slice(known)) termAt[id] ??= i + 1;
      }
    };
    const zhHtml = zh ? render(zh, zhHead, ctx.zh, 'zh') : null;
    const enHtml = en && !same ? render(en, enHead, ctx.en, 'en') : null;
    const heading = !def ? (zh ?? en ?? '').match(/^(#{2,4})\s/)?.[1].length : undefined;
    if (head) heads.set(i, head);
    const enText = en ? textOf(en, 'en') : '';
    blocks.push({
      id: `p-${i + 1}`,
      n: i + 1,
      fp: fingerprint(enText || zhText),
      zhHtml,
      enHtml,
      zhText,
      enText,
      start,
      fn: def ? { label: def.label, n: footnotes.get(def.label)! } : undefined,
      fig: !!zhHtml?.startsWith('<figure') && !!enHtml?.startsWith('<figure'),
      heading,
      post: head ? (head.narration ? { narration: true } : {}) : undefined,
    });
  }
  markPosts(blocks, heads, dir, issues);

  for (const label of footnotes.keys())
    if (!rich.footnotesUsed!.has(label)) issues.warn(dir, `脚注 [^${label}] 有定义但正文中没有引用`);
  const reported = new Set<string>();
  for (const p of rich.problems!) {
    if (reported.has(p.message)) continue;
    reported.add(p.message);
    if (p.level === 'error') issues.error(dir, p.message);
    else issues.warn(dir, p.message);
  }
  const toc = blocks
    .filter((b) => b.heading)
    .map((b) => ({ n: b.n, level: b.heading!, zh: b.zhText, en: b.enText }));
  const linked = new Set<string>();
  for (const b of blocks)
    for (const m of b.zhHtml?.matchAll(/href="(\/(?:library|fiction|podcasts)\/[^"#]+)/g) ?? []) if (m[1] !== url) linked.add(m[1]);
  const difficulty: DifficultyInfo = meta.difficulty
    ? { d: meta.difficulty, by: 'editor', why: [] }
    : estimateDifficulty({ kind, chars: zhChars, concepts: [...state.used].filter((id) => ctx.concepts.has(id)).length, math: rich.math!.used, links: linked.size });

  return {
    kind,
    key,
    url,
    dir,
    meta,
    blocks,
    notes: loadNotes(dir, key, blocks.length, ctx),
    terms: [...state.used].sort(),
    termAt,
    zhChars,
    toc: toc.length >= 3 ? toc : [],
    hasMath: rich.math!.used,
    images: listImages(dir),
    difficulty,
    skills: meta.skills ?? skillsForTopics(meta.topics, ctx.skills),
    example,
  };
}

/**
 * Marks empty posts (a header followed by another header, a heading or the end of the piece) and
 * reports headers that look wrong. Where a thread shows icons, a character post without one has
 * usually lost it in translation: the original is the reference (docs/CONTENT_FORMAT.md, 帖头与头像).
 */
export function markPosts(blocks: Block[], heads: Map<number, PostHead>, dir: string, issues: Ctx['issues']) {
  if (!heads.size) return;
  const withIcon = [...heads.values()].some((h) => h.avatar);
  const shown = blocks.filter((b) => !b.fn);
  shown.forEach((b, k) => {
    const head = heads.get(b.n - 1);
    if (!head || !b.post) return;
    const next = shown[k + 1];
    if (!next || next.post || next.heading) {
      b.post.empty = true;
      // An empty post shows its icon large (reader.css), so it takes the larger copy.
      if (b.zhHtml) b.zhHtml = largerAvatar(b.zhHtml);
      if (b.enHtml) b.enHtml = largerAvatar(b.enHtml);
    }
    if (b.post.empty && !head.avatar)
      issues.warn(dir, `第 ${b.n} 段：帖子只有帖头，既没有正文也没有头像，读者什么都看不到。原文的空帖靠头像表情表达，请对照原文补上头像`);
    else if (withIcon && !head.avatar && !head.narration)
      issues.warn(dir, `第 ${b.n} 段：帖头“${head.name}”没有头像，而本章其他帖子有。请对照原文补上头像；原文确实没有就保留现状，并告诉负责人`);
  });
}

/** First 10 hex digits of SHA-256 over the plain text with whitespace collapsed. The backend
 *  re-anchors feedback by matching these (published at /data/anchors.json). */
export function fingerprint(text: string): string {
  return createHash('sha256').update(text.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 10);
}
