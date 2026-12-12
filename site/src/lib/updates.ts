// 「更新」: what changed on the site, in three parts (pages/updates/):
//
//   - 最新发布: new and revised pieces, derived at build time from `published` / `updated` in the
//     content's meta.yaml. Nothing to maintain by hand.
//   - 更新日志: the changelog, kept in src/data/changelog.yaml, newest first.
//   - 路线图: the long-term plan, kept in src/data/roadmap.yaml, as now / next / later, in two
//     tracks like the updates themselves: 功能 (what the site does) and 内容 (what there is to read).
//
// Both YAML files are checked here when the site is built: a malformed entry stops the build with a
// message naming the entry, instead of silently disappearing from the page.

import type { Piece, SiteData } from './content/types.ts';

// ---- content updates ----------------------------------------------------------------------------

export type ContentKind = Piece['kind'];

export interface ContentUpdate {
  /** YYYY-MM-DD. */
  date: string;
  type: 'new' | 'updated';
  kind: ContentKind;
  title: string;
  titleEn?: string;
  url: string;
  /** The work or show a chapter or episode belongs to. */
  group?: string;
  /** Several chapters of one work published the same day are one entry: their numbers. */
  chapters?: number[];
  summary?: string;
  status: Piece['meta']['status'];
}

const day = (d?: string) => d?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];

/** Every new or revised piece, newest first. Chapters of one work on one day are folded together. */
export function contentUpdates(data: Pick<SiteData, 'pieces' | 'works' | 'shows'>): ContentUpdate[] {
  const owner = new Map<string, string>();
  for (const w of data.works) for (const c of w.chapters) owner.set(c.key, w.meta.title);
  for (const s of data.shows) for (const e of s.episodes) owner.set(e.key, s.meta.title);
  const entry = (p: Piece, date: string, type: ContentUpdate['type']): ContentUpdate => ({
    date,
    type,
    kind: p.kind,
    title: p.meta.title,
    ...(p.meta.title_en ? { titleEn: p.meta.title_en } : {}),
    url: p.url,
    ...(owner.has(p.key) ? { group: owner.get(p.key) } : {}),
    ...(p.meta.summary ? { summary: p.meta.summary } : {}),
    status: p.meta.status,
  });

  const out: ContentUpdate[] = [];
  // New chapters by day and work, folded into one entry that links to the first of them.
  const chapterDays = new Map<string, { date: string; chapters: Piece[] }>();
  for (const p of data.pieces.values()) {
    const published = day(p.meta.published);
    const updated = day(p.meta.updated);
    if (published && p.kind === 'chapter' && p.meta.number !== undefined) {
      const key = `${published}|${owner.get(p.key) ?? p.key}`;
      const same = chapterDays.get(key) ?? { date: published, chapters: [] };
      same.chapters.push(p);
      chapterDays.set(key, same);
    } else if (published) out.push(entry(p, published, 'new'));
    if (updated && (!published || updated > published)) out.push(entry(p, updated, 'updated'));
  }
  for (const { date, chapters } of chapterDays.values()) {
    chapters.sort((a, b) => a.meta.number! - b.meta.number!);
    out.push({ ...entry(chapters[0], date, 'new'), chapters: chapters.map((c) => c.meta.number!) });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || (a.type === b.type ? 0 : a.type === 'new' ? -1 : 1) || a.title.localeCompare(b.title, 'zh'));
}

/** The newest pieces, for the home page: articles, chapters and episodes alike. */
export function latestPieces(data: Pick<SiteData, 'pieces'>, n: number): Piece[] {
  return [...data.pieces.values()]
    .filter((p) => day(p.meta.published))
    .sort((a, b) => day(b.meta.published)!.localeCompare(day(a.meta.published)!) || a.meta.title.localeCompare(b.meta.title, 'zh'))
    .slice(0, n);
}

/** One card in the home page's 最新发布: a single piece, or a run of chapters (or episodes) of one
 *  serial that came out back to back, newest first, so one long novel does not fill the list. */
export type FeedItem =
  | { piece: Piece }
  | { series: { title: string; url: string }; kind: ContentKind; pieces: Piece[] };

/** The home feed: the newest pieces, with consecutive pieces of the same work or show folded into one
 *  card. `n` counts cards, not pieces. Within a card the pieces are in reading order. */
export function latestFeed(data: Pick<SiteData, 'pieces' | 'works' | 'shows'>, n: number): FeedItem[] {
  const owner = new Map<string, { title: string; url: string }>();
  for (const w of data.works) for (const c of w.chapters) owner.set(c.key, { title: w.meta.title, url: w.url });
  for (const s of data.shows) for (const e of s.episodes) owner.set(e.key, { title: s.meta.title, url: s.url });
  // Newest first; on one day, the pieces of one serial sit together (by its title), newest number first.
  const sortKey = (p: Piece) => owner.get(p.key)?.title ?? p.meta.title;
  const pieces = [...data.pieces.values()]
    .filter((p) => day(p.meta.published))
    .sort(
      (a, b) =>
        day(b.meta.published)!.localeCompare(day(a.meta.published)!) ||
        sortKey(a).localeCompare(sortKey(b), 'zh') ||
        (b.meta.number ?? 0) - (a.meta.number ?? 0),
    );
  const out: FeedItem[] = [];
  for (const p of pieces) {
    const series = owner.get(p.key);
    const last = out.at(-1);
    if (series && last && 'series' in last && last.series.url === series.url) {
      last.pieces.push(p);
      continue;
    }
    const prev = last && 'piece' in last ? last.piece : undefined;
    if (series && prev && owner.get(prev.key)?.url === series.url) {
      out[out.length - 1] = { series, kind: p.kind, pieces: [prev, p] };
      continue;
    }
    if (out.length === n) break;
    out.push({ piece: p });
  }
  for (const item of out) if ('series' in item) item.pieces.sort((a, b) => (a.meta.number ?? 0) - (b.meta.number ?? 0));
  return out;
}

/** [1, 2, 3, 5] → "第 1–3、5 章": the chapters of one folded entry. */
export function chapterRange(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  // A chapter split into reading pages (1.1 … 1.9) is one chapter's worth of updates: one range.
  if (
    sorted.length > 2 &&
    sorted.every((n) => !Number.isInteger(n) && Math.floor(n) === Math.floor(sorted[0]))
  )
    return `第 ${sorted[0]}–${sorted.at(-1)} 节`;
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    runs.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return `第 ${runs.join('、')} 章`;
}

/** "2026-10-03" → "10月3日". */
export function dayLabel(date: string): string {
  return `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;
}

/** "2026-10" → "2026 年 10 月": the month headings of the update lists. */
export function monthLabel(date: string): string {
  const [y, m] = date.split('-');
  return `${y} 年 ${Number(m)} 月`;
}

/** Group dated entries by month, keeping their order. */
export function byMonth<T extends { date: string }>(list: T[]): { month: string; items: T[] }[] {
  const groups: { month: string; items: T[] }[] = [];
  for (const item of list) {
    const month = item.date.slice(0, 7);
    if (groups.at(-1)?.month !== month) groups.push({ month, items: [] });
    groups.at(-1)!.items.push(item);
  }
  return groups;
}

/** Entries are already ordered newest first by contentUpdates or parseChangelog. */
export function byDay<T extends { date: string }>(items: T[]): { date: string; items: T[] }[] {
  const days = new Map<string, T[]>();
  for (const item of items) {
    if (!days.has(item.date)) days.set(item.date, []);
    days.get(item.date)!.push(item);
  }
  return Array.from(days, ([date, items]) => ({ date, items }));
}

// ---- changelog ------------------------------------------------------------------------------------

export const CHANGE_TYPES = ['new', 'improved', 'fixed', 'removed'] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];
export const CHANGE_LABEL: Record<ChangeType, string> = { new: '新增', improved: '改进', fixed: '修复', removed: '移除' };

export interface Release {
  /** YYYY-MM-DD. */
  date: string;
  /** Stable anchor for links: #<id>. */
  id: string;
  title: string;
  summary?: string;
  changes: { type: ChangeType; text: string }[];
}

// ---- roadmap --------------------------------------------------------------------------------------

export const STAGES = ['now', 'next', 'later'] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { now: '短期', next: '中期', later: '长期' };

export const TRACKS = ['feature', 'content'] as const;
export type Track = (typeof TRACKS)[number];
export const TRACK_LABEL: Record<Track, string> = { feature: '功能', content: '内容' };

export interface RoadmapItem {
  id: string;
  title: string;
  stage: Stage;
  /** 功能: the site and its tools. 内容: translations, the glossary, guides. */
  track: Track;
  area: string;
  summary: string;
  /** What it waits for, or why it is not sooner. */
  note?: string;
}

export interface Roadmap {
  /** YYYY-MM-DD: when the plan was last reviewed. */
  updated: string;
  items: RoadmapItem[];
}

// ---- validation -----------------------------------------------------------------------------------

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** YAML reads an unquoted 2026-12-05 as a Date; the files may write dates either way. */
const dateOf = (v: unknown): string | undefined =>
  v instanceof Date && !Number.isNaN(v.getTime()) ? v.toISOString().slice(0, 10) : typeof v === 'string' && DATE.test(v) ? v : undefined;
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function unknownKeys(o: Record<string, unknown>, allowed: string[], where: string) {
  const extra = Object.keys(o).filter((k) => !allowed.includes(k));
  if (extra.length) throw new Error(`${where}：未知字段 ${extra.join('、')}（可用：${allowed.join('、')}）`);
}

export function parseChangelog(raw: unknown, file = 'changelog.yaml'): Release[] {
  if (!Array.isArray(raw)) throw new Error(`${file}：应为一个列表，每项是一次更新`);
  const seen = new Set<string>();
  const releases = raw.map((r, i): Release => {
    const where = `${file} 第 ${i + 1} 项`;
    if (!isObj(r)) throw new Error(`${where}：应为一个对象`);
    unknownKeys(r, ['date', 'id', 'title', 'summary', 'changes'], where);
    const date = dateOf(r.date);
    if (!date) throw new Error(`${where}：date 应为 YYYY-MM-DD`);
    const id = text(r.id);
    if (!id || !ID.test(id)) throw new Error(`${where}：id 应为小写字母、数字和连字符，例如 2026-12-redesign`);
    if (seen.has(id)) throw new Error(`${where}：id "${id}" 重复`);
    seen.add(id);
    const title = text(r.title);
    if (!title) throw new Error(`${where}：缺少 title`);
    if (r.summary !== undefined && !text(r.summary)) throw new Error(`${where}：summary 应为非空文字`);
    if (!Array.isArray(r.changes) || !r.changes.length) throw new Error(`${where}：changes 应为非空列表`);
    const changes = r.changes.map((c, j) => {
      const at = `${where} changes 第 ${j + 1} 条`;
      if (!isObj(c)) throw new Error(`${at}：应写成 { type, text }`);
      unknownKeys(c, ['type', 'text'], at);
      if (!CHANGE_TYPES.includes(c.type as ChangeType)) throw new Error(`${at}：type 应为 ${CHANGE_TYPES.join(' / ')}`);
      const t = text(c.text);
      if (!t) throw new Error(`${at}：缺少 text`);
      return { type: c.type as ChangeType, text: t };
    });
    return { date, id, title, ...(text(r.summary) ? { summary: text(r.summary) } : {}), changes };
  });
  for (let i = 1; i < releases.length; i++)
    if (releases[i].date > releases[i - 1].date) throw new Error(`${file}：请按日期从新到旧排列（"${releases[i].id}" 比上一项新）`);
  return releases;
}

export function parseRoadmap(raw: unknown, file = 'roadmap.yaml'): Roadmap {
  if (!isObj(raw)) throw new Error(`${file}：应为一个对象，含 updated 和 items`);
  unknownKeys(raw, ['updated', 'items'], file);
  const updated = dateOf(raw.updated);
  if (!updated) throw new Error(`${file}：updated 应为 YYYY-MM-DD`);
  if (!Array.isArray(raw.items)) throw new Error(`${file}：items 应为列表`);
  const seen = new Set<string>();
  const items = raw.items.map((r, i): RoadmapItem => {
    const where = `${file} items 第 ${i + 1} 项`;
    if (!isObj(r)) throw new Error(`${where}：应为一个对象`);
    unknownKeys(r, ['id', 'title', 'stage', 'track', 'area', 'summary', 'note'], where);
    const id = text(r.id);
    if (!id || !ID.test(id)) throw new Error(`${where}：id 应为小写字母、数字和连字符`);
    if (seen.has(id)) throw new Error(`${where}：id "${id}" 重复`);
    seen.add(id);
    const title = text(r.title);
    const area = text(r.area);
    const summary = text(r.summary);
    if (!title || !area || !summary) throw new Error(`${where}：title、area、summary 都需要填写`);
    if (!STAGES.includes(r.stage as Stage)) throw new Error(`${where}：stage 应为 ${STAGES.join(' / ')}`);
    if (!TRACKS.includes(r.track as Track)) throw new Error(`${where}：track 应为 ${TRACKS.join(' / ')}（功能 / 内容）`);
    if (r.note !== undefined && !text(r.note)) throw new Error(`${where}：note 应为非空文字`);
    return { id, title, stage: r.stage as Stage, track: r.track as Track, area, summary, ...(text(r.note) ? { note: text(r.note) } : {}) };
  });
  return { updated, items };
}

/** Roadmap items by stage, in file order within each. */
export function byStage(items: RoadmapItem[]): Record<Stage, RoadmapItem[]> {
  return { now: items.filter((i) => i.stage === 'now'), next: items.filter((i) => i.stage === 'next'), later: items.filter((i) => i.stage === 'later') };
}
