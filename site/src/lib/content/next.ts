// 读完之后: what a reading page offers when the text ends (components/NextSteps.astro).
//
// One obvious next step, then a few quieter ones. In order of how sure we are the reader wants it:
//   1. the next chapter or episode of the same work or show;
//   2. the next stop on a reading guide (阅读指南) that includes this page, or that includes the
//      whole work once its last translated chapter is read;
//   3. for articles, a few others on the same topics.
// A reader who reaches the newest translated chapter of a work is told so, and where new chapters appear.

import { minutesLabel, readingMinutes, KIND_LABEL } from '../ui.ts';
import type { Guide, Piece, SiteData } from './types.ts';

export interface StepLink {
  href: string;
  /** What kind of step: 「下一节」「下一章」「下一集」「路线下一篇」. */
  label: string;
  title: string;
  /** A line under the title: the chapter's summary, or the guide's note on the item. */
  sub?: string;
  /** 「文章 · 约 3 分钟」. */
  meta?: string;
  /** Another site: opens in a new tab and is not what → follows. */
  external?: boolean;
  /** The page's name in 继续阅读 on the home page, with its work or show: 「坠机 · 1.2」. */
  name?: string;
}

export interface GuidePlace {
  title: string;
  url: string;
  /** 1-based position of this page in the guide, and the guide's length. */
  at: number;
  total: number;
  /** The guide's next item; absent at the end of the guide. */
  next?: StepLink;
}

export interface NextSteps {
  /** The one step shown as a card; also what → (ArrowRight) opens. */
  primary?: StepLink;
  prev?: StepLink;
  /** The work's or show's page: 「目录」. */
  up?: { href: string; label: string };
  guides: GuidePlace[];
  /** The newest translated chapter of this work has been reached. */
  caughtUp?: { work: string; complete: boolean; unit: '章' | '节'; feed: string };
  related: StepLink[];
}

/** A chapter whose title is only its number (「1.2」) is named with its work: 「坠机 1.2」. */
export function chapterName(c: Piece, work?: string): string {
  if (/^[\d.\s]+$/.test(c.meta.title)) return work ? `${work} ${c.meta.title}` : c.meta.title;
  return Number.isInteger(c.meta.number) ? `第 ${c.meta.number} 章 ${c.meta.title}` : c.meta.title;
}

/** 「节」 for the parts of a split chapter (1.1, 1.2), 「章」 otherwise. */
export function chapterUnit(c: Piece): '章' | '节' {
  return c.meta.number !== undefined && !Number.isInteger(c.meta.number) ? '节' : '章';
}

const timeOf = (p: Piece) => (p.zhChars > 0 ? minutesLabel(readingMinutes(p)) : undefined);

export function nextSteps(piece: Piece, data: SiteData): NextSteps {
  const work = piece.kind === 'chapter' ? data.works.find((w) => w.chapters.includes(piece)) : undefined;
  const show = piece.kind === 'episode' ? data.shows.find((s) => s.episodes.includes(piece)) : undefined;
  const list = work?.chapters ?? show?.episodes ?? [];
  const i = list.indexOf(piece);
  const out: NextSteps = { guides: [], related: [] };

  const seq = (p: Piece, dir: '上' | '下'): StepLink =>
    work
      ? {
          href: p.url,
          label: `${dir}一${chapterUnit(p)}`,
          title: chapterName(p),
          // A bare-number chapter is named by its summary; a titled one needs no second line.
          sub: /^[\d.\s]+$/.test(p.meta.title) ? p.meta.summary : undefined,
          meta: timeOf(p),
          name: `${work.meta.title} · ${p.meta.title}`,
        }
      : { href: p.url, label: `${dir}一集`, title: p.meta.title, sub: p.meta.summary, meta: timeOf(p), name: `${show!.meta.title} · ${p.meta.title}` };
  if (i > 0) out.prev = seq(list[i - 1], '上');
  if (i >= 0 && i < list.length - 1) out.primary = seq(list[i + 1], '下');
  if (work) out.up = { href: work.url, label: '目录' };
  else if (show) out.up = { href: show.url, label: '全部单集' };
  const last = i >= 0 && i === list.length - 1;
  if (work && last) out.caughtUp = { work: work.meta.title, complete: work.meta.status === 'complete', unit: chapterUnit(piece), feed: `${work.url}rss.xml` };

  // Guides that include this page, or the whole work or show once its last translated part is read.
  const group = work ? `fiction/${work.slug}` : show ? `podcasts/${show.slug}` : undefined;
  for (const g of data.guides) {
    const at = g.items.findIndex((it) => it.pieceKey === piece.key || (last && group !== undefined && it.ref === group));
    if (at < 0) continue;
    out.guides.push({ title: g.title, url: g.url, at: at + 1, total: g.items.length, next: guideNext(g, at, data) });
  }
  if (!out.primary) out.primary = out.guides.find((g) => g.next)?.next;

  if (piece.kind === 'article') out.related = related(piece, data, out.primary?.href);
  return out;
}

function guideNext(g: Guide, at: number, data: SiteData): StepLink | undefined {
  const it = g.items[at + 1];
  if (!it) return undefined;
  const p = it.pieceKey ? data.pieces.get(it.pieceKey) : undefined;
  const kind = p ? KIND_LABEL[p.kind] : it.kindLabel;
  return {
    href: it.url,
    label: '路线下一篇',
    title: it.title,
    sub: it.note,
    meta: [kind, p && timeOf(p)].filter(Boolean).join(' · '),
    external: it.external || undefined,
  };
}

/** Up to three other articles: shared topics count most, the same section (AI 相关 / 日常) a little, newer first. */
function related(piece: Piece, data: SiteData, skip?: string): StepLink[] {
  const topics = new Set(piece.meta.topics);
  return data.articles
    .filter((a) => a !== piece && a.url !== skip)
    .map((a) => ({
      a,
      score: a.meta.topics.filter((t) => topics.has(t)).length * 2 + (a.meta.section === piece.meta.section ? 1 : 0),
    }))
    .filter((x) => x.score >= 2)
    .sort((x, y) => y.score - x.score || (y.a.meta.published ?? '').localeCompare(x.a.meta.published ?? ''))
    .slice(0, 3)
    .map(({ a }) => ({ href: a.url, label: '相关文章', title: a.meta.title, sub: a.meta.summary, meta: timeOf(a) }));
}
