// Build-time only: turns the site's real pieces into the slab records embedded in /lab/archive/.
// Runs in the page frontmatter, so none of this ships to the browser.

import type { Piece, SiteData, Status } from '../../lib/content/types.ts';

export type ItemKind = 'article' | 'chapter' | 'episode';

export interface ArchiveItem {
  /** Short id used in ?slug=, e.g. "noticing-confusion" or "lighthouse-001". */
  id: string;
  code: string;
  kind: ItemKind;
  /** 0 = writing strand, 1 = fiction and audio strand. */
  strand: 0 | 1;
  title: string;
  titleEn: string;
  author: string;
  /** Work or show the piece belongs to (chapters, episodes). */
  series: string;
  status: Status;
  topics: string[];
  minutes: number;
  duration: string;
  summary: string;
  first: string;
  url: string;
  date: string;
}

export interface ArchiveData {
  items: ArchiveItem[];
  topics: { name: string; count: number }[];
  kinds: { kind: ItemKind; count: number }[];
}

export const KIND_LABEL: Record<ItemKind, string> = { article: '文章', chapter: '小说', episode: '播客' };
export const STATUS_LABEL: Record<Status, string> = { machine_draft: '机翻草稿', reviewed: '已校对', polished: '已精修', unverified: '待核对' };

function trim(s: string | undefined, max: number): string {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/** First real paragraph (not a heading, not a one-liner). */
function firstParagraph(p: Piece): string {
  const b = p.blocks.find((b) => b.zhText.trim().length > 24 && !/^<h\d/.test(b.zhHtml ?? '')) ?? p.blocks[0];
  return trim(b?.zhText, 150);
}

function idOf(url: string): string {
  return url.split('/').filter(Boolean).slice(1).join('-');
}

const byDate = (a: Piece, b: Piece) => (a.meta.published ?? '').localeCompare(b.meta.published ?? '') || a.key.localeCompare(b.key);

export function buildArchiveData(site: SiteData): ArchiveData {
  const items: ArchiveItem[] = [];
  const add = (p: Piece, code: string, extra: { author?: string; series?: string; topics?: string[]; summary?: string }) => {
    items.push({
      id: idOf(p.url),
      code,
      kind: p.kind,
      strand: p.kind === 'article' ? 0 : 1,
      title: p.meta.title,
      titleEn: p.meta.title_en,
      author: p.meta.author ?? extra.author ?? '',
      series: extra.series ?? '',
      status: p.meta.status,
      topics: p.meta.topics.length ? p.meta.topics : extra.topics ?? [],
      minutes: Math.max(1, Math.round(p.zhChars / 400)),
      duration: p.meta.duration ?? '',
      summary: trim(p.meta.summary ?? extra.summary, 120),
      first: firstParagraph(p),
      url: p.url,
      date: p.meta.published ?? '',
    });
  };

  [...site.articles].sort(byDate).forEach((p, i) => add(p, `LIB-${String(i + 1).padStart(4, '0')}`, {}));
  let ch = 0;
  for (const w of site.works)
    for (const p of w.chapters)
      add(p, `CH-${String(++ch).padStart(3, '0')}`, { author: w.meta.author, series: w.meta.title, topics: w.meta.topics });
  let ep = 0;
  for (const s of site.shows)
    for (const p of s.episodes)
      add(p, `COM-${String(++ep).padStart(3, '0')}`, { author: s.meta.hosts.join('、'), series: s.meta.title });

  const topicCount = new Map<string, number>();
  for (const it of items) for (const t of it.topics) topicCount.set(t, (topicCount.get(t) ?? 0) + 1);
  const topics = [...topicCount].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh'));
  const kinds = (['article', 'chapter', 'episode'] as ItemKind[]).map((kind) => ({ kind, count: items.filter((i) => i.kind === kind).length }));
  return { items, topics, kinds };
}
