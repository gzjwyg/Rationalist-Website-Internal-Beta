// What a link preview shows of a piece (LessWrong-style hover previews, scripts/preview.ts): its
// title, byline, length and difficulty, summary and its opening paragraphs. Written at build time
// to /data/preview/<url path>.json, one small file per piece, fetched only when a reader hovers.

import type { Piece, SiteData } from './content/types.ts';
import { difficultyRule } from './progression.ts';
import { names, readingMinutes } from './ui.ts';

export interface PiecePreview {
  /** Format version. */
  v: 1;
  url: string;
  key: string;
  kind: Piece['kind'];
  title: string;
  titleEn?: string;
  /** The work or show a chapter or episode belongs to, and the chapter number. */
  group?: string;
  number?: number;
  author?: string;
  translators?: string;
  minutes?: number;
  difficulty: { d: number; label: string };
  summary?: string;
  /** Opening paragraphs, plain text. None for fiction chapters: an opening can give away the plot. */
  excerpt: string[];
  /** Published on this site, YYYY-MM-DD. */
  published?: string;
  /** Host of the original. */
  source?: string;
}

/** Characters of opening text shown in a preview, about two short paragraphs. */
const EXCERPT_CHARS = 240;

/**
 * The opening paragraphs: body text only (no headings, figures, footnotes, spoilers, collapsed
 * details or embeds), cut at about EXCERPT_CHARS, ending with an ellipsis when cut.
 */
export function excerptOf(piece: Piece, max = EXCERPT_CHARS): string[] {
  const out: string[] = [];
  let left = max;
  for (const b of piece.blocks) {
    if (left <= 0) break;
    if (b.fn || b.heading || b.fig) continue;
    const html = b.zhHtml ?? b.enHtml ?? '';
    if (/^\s*<(details|div class="embed")/.test(html) || /^\s*<(figure|img|table|pre)\b/.test(html)) continue;
    const text = (b.zhHtml ? b.zhText : b.enText).trim();
    if (!text) continue;
    if (text.length <= left) {
      out.push(text);
      left -= text.length;
    } else if (out.length && left < 60) {
      // Too little room left to start another paragraph: stop at the end of the last one.
      break;
    } else {
      // Cut after the last sentence end that fits, else at the limit.
      const head = text.slice(0, left);
      const stop = Math.max(...['。', '！', '？', '. ', '! ', '? '].map((m) => head.lastIndexOf(m)));
      out.push((stop > left * 0.5 ? head.slice(0, stop + 1) : head).trim() + '…');
      left = 0;
    }
  }
  return out;
}

export function previewOf(piece: Piece, data: SiteData): PiecePreview {
  const { meta } = piece;
  let group: string | undefined;
  for (const w of data.works) if (w.chapters.some((c) => c.key === piece.key)) group = w.meta.title;
  for (const s of data.shows) if (s.episodes.some((e) => e.key === piece.key)) group = s.meta.title;
  let source: string | undefined;
  try {
    source = meta.source_url ? new URL(meta.source_url).hostname.replace(/^www\./, '') : undefined;
  } catch {
    source = undefined;
  }
  return {
    v: 1,
    url: piece.url,
    key: piece.key,
    kind: piece.kind,
    title: meta.title,
    ...(meta.title_en && meta.title_en !== meta.title ? { titleEn: meta.title_en } : {}),
    ...(group ? { group } : {}),
    ...(piece.kind === 'chapter' && meta.number !== undefined ? { number: meta.number } : {}),
    ...(meta.author ? { author: meta.author } : {}),
    ...(meta.translators.length ? { translators: names(meta.translators) } : {}),
    ...(piece.zhChars > 0 ? { minutes: readingMinutes(piece) } : {}),
    difficulty: { d: piece.difficulty.d, label: difficultyRule(piece.difficulty.d).zh },
    ...(meta.summary ? { summary: meta.summary } : {}),
    excerpt: piece.kind === 'chapter' ? [] : excerptOf(piece),
    ...(meta.published ? { published: meta.published.slice(0, 10) } : {}),
    ...(source ? { source } : {}),
  };
}

/** The preview file for a page path: "/library/x/" → "/data/preview/library/x.json". */
export function previewPath(pathname: string): string {
  return `/data/preview/${pathname.replace(/^\/+|\/+$/g, '')}.json`;
}
