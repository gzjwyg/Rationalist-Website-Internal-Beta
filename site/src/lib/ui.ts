// Display helpers shared by pages and components (build time only).

import type { Person, Piece, Status } from './content/types.ts';
import type { PieceKind } from './content/kinds.ts';

export const STATUS_LABEL: Record<Status, string> = {
  machine_draft: '机翻草稿',
  reviewed: '已校对',
  polished: '已精修',
  unverified: '待核对',
};

export const STATUS_HELP: Record<Status, string> = {
  machine_draft: '由 AI 翻译，尚未经人工校对，可能有错误。',
  reviewed: 'AI 初译后，由人工逐段对照原文校对。',
  polished: '经人工校对并润色，可作为参考译本。',
  unverified: '所提供的译本未注明校对情况。',
};

export const KIND_LABEL: Record<PieceKind, string> = { article: '文章', chapter: '小说', episode: '播客' };

export function names(list: Person[]): string {
  return list.map((p) => p.name).join('、');
}

/** Reading time in minutes, assuming ~400 Chinese characters per minute. */
export function readingMinutes(piece: Piece): number {
  return Math.max(1, Math.round(piece.zhChars / 400));
}

/** How wide a run of text sets, in em: Han characters and full-width punctuation take a whole em,
 *  Latin letters, digits and spaces about half. A reader block multiplies this into its placeholder
 *  height (reader.css), so a paragraph not yet laid out takes about the room it will need. */
export function textEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    em += c < 0x80 ? (c === 32 ? 0.3 : 0.55) : c >= 0x2e80 || (c >= 0x2010 && c <= 0x206f) ? 1 : 0.6;
  }
  return Math.round(em);
}

/** A reading time as readers say it: 「约 12 分钟」, then half hours, then whole hours (「约 14 小时」). */
export function minutesLabel(min: number): string {
  if (min < 60) return `约 ${Math.max(1, Math.round(min))} 分钟`;
  const h = min / 60;
  return `约 ${h < 10 ? Math.round(h * 2) / 2 : Math.round(h)} 小时`;
}

/** A length in Chinese characters, rounded the way readers say it: 「约 4800 字」, 「约 33 万字」. */
export function charCount(n: number): string {
  if (n < 10_000) return `约 ${Math.max(100, Math.round(n / 100) * 100)} 字`;
  const wan = n / 10_000;
  return `约 ${wan < 10 ? Number(wan.toFixed(1)) : Math.round(wan)} 万字`;
}

export function formatDate(d?: string): string {
  if (!d) return '';
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]} 年 ${Number(m[2])} 月 ${Number(m[3])} 日` : d;
}

/** "2026-10-01" → "2026.10.01": dates in lists, where the long form would wrap. */
export function shortDate(d?: string): string {
  const m = d?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : (d ?? '');
}

export function hostOf(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Glossary domains (glossary/*.yaml `domain`) as readers see them. */
export const DOMAIN_LABEL: Record<string, string> = {
  rationality: '理性',
  bias: '认知偏误',
  'ai-safety': 'AI 安全',
  ea: '有效利他',
  community: '社群',
  hpmor: 'HPMOR',
};
