// The feed (信息流): compact cards built from the site data at build time, published as small JSON
// pages per card type (/data/feed/<type>-<n>.json, see pages/data/feed/[file].json.ts). The
// browser mixes them into an endless stream (src/scripts/feed/index.ts). Calibration quiz cards are made
// in the browser from src/lib/calibration.ts.

import type { Piece, SiteData, Status } from './content/types.ts';
import { EXPERIMENTS } from './experiments.ts';
import { readXp } from './progression.ts';
import { DOMAIN_LABEL, readingMinutes } from './ui.ts';

export type PieceCard = {
  t: 'piece';
  id: string;
  url: string;
  kind: Piece['kind'];
  title: string;
  en?: string;
  /** Work or show title, for chapters and episodes. */
  parent?: string;
  num?: number;
  sum: string;
  img?: { src: string; w?: number; h?: number; alt: string };
  status: Status;
  topics: string[];
  min: number;
  /** Difficulty 1–5 and the skills it trains (docs/PROGRESSION.md#difficulty). */
  d: number;
  skills: string[];
  /** XP for finishing it (articles and chapters). */
  xp?: number;
  date?: string;
  example?: boolean;
};
export type QuoteCard = { t: 'quote'; id: string; url: string; pk: Piece['kind']; zh: string; en?: string; from: string; parent?: string; n: number };
export type TermCard = { t: 'term'; id: string; zh: string; en: string; note?: string; avoid?: string[]; domain?: string; kind: string };
export type GuideCard = { t: 'guide'; id: string; url: string; title: string; why: string; sum?: string; items: { title: string; kind: string }[] };
export type FaqCard = { t: 'faq'; id: string; url: string; q: string; a: string; work?: string; maxCh?: number };
export type DirCard = { t: 'dir'; id: string; url: string; title: string; en?: string; platform: string; translator?: string; status: string; kind: string; coverage?: string };
export type LabCard = { t: 'lab'; id: string; url: string; zh: string; en: string; pitch: string; img: string; section: string };
/** One question from a drill, answered in place (no XP; the full drill is one tap away). */
export type DrillCard = {
  t: 'drill';
  id: string;
  url: string;
  drill: string;
  kind: 'single' | 'truefalse' | 'probability';
  q: string;
  options?: string[];
  answer: number | boolean;
  explain?: string;
  skills: string[];
};

export type FeedCard = PieceCard | QuoteCard | TermCard | GuideCard | FaqCard | DirCard | LabCard | DrillCard;
export type FeedType = FeedCard['t'];

/** Cards per JSON page. */
export const PAGE_SIZE = 24;

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const CJK = /[㐀-鿿]/g;
const cjkLen = (s: string) => (s.match(CJK) ?? []).length;

function firstImage(p: Piece): PieceCard['img'] {
  for (const b of p.blocks) {
    const tag = b.zhHtml?.match(/<img [^>]*>/)?.[0];
    if (!tag) continue;
    const attr = (name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1];
    const src = attr('src');
    if (!src) continue;
    const w = attr('width');
    const h = attr('height');
    return { src, w: w ? Number(w) : undefined, h: h ? Number(h) : undefined, alt: attr('alt') ?? '' };
  }
  return undefined;
}

function excerpt(p: Piece): string {
  if (p.meta.summary) return p.meta.summary;
  const body = p.blocks.find((b) => !b.heading && !b.fn && !b.fig && cjkLen(b.zhText) > 20);
  return clip(body?.zhText ?? '', 110);
}

/** One or two paragraphs per piece that stand on their own: mid-length, preferring emphasis or a
 *  glossary term, from the middle of the text rather than the opening. */
function quotes(p: Piece, parent?: string): QuoteCard[] {
  const body = p.blocks.filter((b) => !b.heading && !b.fn && !b.fig && b.zhHtml && !/^<(details|div class="embed|figure|pre|table)/.test(b.zhHtml));
  const scored = body
    .map((b, i) => {
      const len = cjkLen(b.zhText);
      if (len < 28 || len > 150 || /^[*_]/.test(b.zhText)) return null;
      let score = 1 - Math.abs(len - 75) / 90;
      if (b.zhHtml!.includes('<strong>')) score += 0.6;
      if (b.zhHtml!.includes('class="term"')) score += 0.3;
      score += 0.4 * (1 - Math.abs(i / Math.max(1, body.length - 1) - 0.5) * 2);
      return { b, score };
    })
    .filter((x): x is { b: Piece['blocks'][number]; score: number } => !!x)
    .sort((a, b) => b.score - a.score);
  const n = p.blocks.length >= 6 ? 2 : 1;
  return scored.slice(0, n).map(({ b }) => ({
    t: 'quote' as const,
    id: `q:${p.key}#${b.id}`,
    url: `${p.url}#${b.id}`,
    pk: p.kind,
    zh: b.zhText,
    en: b.enText ? clip(b.enText, 260) : undefined,
    from: p.meta.title,
    parent,
    n: b.n,
  }));
}

const built = new WeakMap<SiteData, Record<FeedType, FeedCard[]>>();

/** All cards by type (once per build: the JSON pages and every feed's markup use it). */
export function buildFeed(data: SiteData): Record<FeedType, FeedCard[]> {
  let feed = built.get(data);
  if (!feed) built.set(data, (feed = makeFeed(data)));
  return feed;
}

function makeFeed(data: SiteData): Record<FeedType, FeedCard[]> {
  const parentOf = (p: Piece) => {
    const [section, group] = p.key.split('/');
    if (section === 'fiction') return data.works.find((w) => w.slug === group)?.meta.title;
    if (section === 'podcasts') return data.shows.find((s) => s.slug === group)?.meta.title;
    return undefined;
  };
  const pieces = [...data.pieces.values()]
    .filter((p) => p.meta.published)
    .sort((a, b) => (b.meta.published ?? '').localeCompare(a.meta.published ?? '') || (a.meta.number ?? 0) - (b.meta.number ?? 0));

  const piece: PieceCard[] = pieces.map((p) => ({
    t: 'piece',
    id: `p:${p.key}`,
    url: p.url,
    kind: p.kind,
    title: p.meta.title,
    en: p.meta.title_en || undefined,
    parent: parentOf(p),
    num: p.meta.number,
    sum: excerpt(p),
    img: firstImage(p),
    status: p.meta.status,
    topics: p.meta.topics,
    min: readingMinutes(p),
    d: p.difficulty.d,
    skills: p.skills,
    xp: p.kind === 'episode' ? undefined : readXp(p.zhChars, p.difficulty.d),
    date: p.meta.updated ?? p.meta.published,
    example: p.example || undefined,
  }));

  const quote = pieces.flatMap((p) => quotes(p, parentOf(p)));

  // Concepts with a note, and names that other translations render differently.
  const term: TermCard[] = data.glossary
    .filter((t) => (t.kind === 'term' && t.note) || t.zh_avoid.length > 0)
    .map((t) => ({
      t: 'term',
      id: `t:${t.id}`,
      zh: t.zh,
      en: t.en,
      note: t.note,
      avoid: t.zh_avoid.length ? t.zh_avoid : undefined,
      domain: t.domain ? (DOMAIN_LABEL[t.domain] ?? t.domain) : undefined,
      kind: t.kind,
    }));

  const guide: GuideCard[] = data.guides.map((g) => ({
    t: 'guide',
    id: `g:${g.slug}`,
    url: g.url,
    title: g.title,
    why: g.motivation,
    sum: g.summary,
    items: g.items.slice(0, 4).map((i) => ({ title: i.title, kind: i.kindLabel })),
  }));

  const faq: FaqCard[] = data.faqs.map((f) => ({
    t: 'faq',
    id: `f:${f.slug}`,
    url: f.url,
    q: f.question,
    a: clip(f.html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), 120),
    work: f.work,
    maxCh: f.max_chapter,
  }));

  const dir: DirCard[] = data.directory.map((d) => ({
    t: 'dir',
    id: `d:${d.id}`,
    url: d.url,
    title: d.title,
    en: d.title_en,
    platform: d.platform,
    translator: d.translator,
    status: d.status,
    kind: d.kind,
    coverage: d.coverage,
  }));

  const lab: LabCard[] = EXPERIMENTS.map((e) => ({
    t: 'lab',
    id: `l:${e.code}`,
    url: e.href,
    zh: e.zh,
    en: e.en,
    pitch: e.pitch,
    img: e.preview,
    section: e.section.label,
  }));

  const drill: DrillCard[] = data.drills.flatMap((d) =>
    d.questions
      .filter((q) => q.kind === 'single' || q.kind === 'truefalse' || q.kind === 'probability')
      .map((q) => ({
        t: 'drill' as const,
        id: `r:${d.id}:${q.id}`,
        url: d.url,
        drill: d.title,
        kind: q.kind as DrillCard['kind'],
        q: q.q,
        options: q.options,
        answer: q.answer as number | boolean,
        explain: q.explain,
        skills: d.skills,
      })),
  );

  return { piece, quote, term, guide, faq, dir, lab, drill };
}

/** Page counts per type, for the browser to know what it can load. */
export function feedIndex(feed: Record<FeedType, FeedCard[]>): Record<FeedType, { total: number; pages: number }> {
  const out = {} as Record<FeedType, { total: number; pages: number }>;
  for (const [t, cards] of Object.entries(feed) as [FeedType, FeedCard[]][])
    out[t] = { total: cards.length, pages: Math.ceil(cards.length / PAGE_SIZE) };
  return out;
}
