// Block splitting. This rule is part of the contract with the proofreading
// workflow and the backend (docs/CONTENT_FORMAT.md): zh.md and en.md are split
// the same way, and block N of one file is the translation of block N of the other.
//
// A block is a run of non-blank lines. Blank lines separate blocks, except
// inside fenced code (``` or ~~~), which always stays in one block.

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

export function splitBlocks(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/g, '\n').replace(/^﻿/, '').split('\n');
  const blocks: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;

  const flush = () => {
    if (current.length) blocks.push(current.join('\n'));
    current = [];
  };

  for (const line of lines) {
    const m = line.match(FENCE);
    if (fence) {
      current.push(line);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
      continue;
    }
    if (m) {
      fence = m[1];
      current.push(line);
      continue;
    }
    if (line.trim() === '') flush();
    else {
      // A new footnote starts a block even with no intervening blank line.
      // Indented continuation lines and fenced examples remain untouched.
      if (/^\[\^[^\]\s]+\]:/.test(line)) flush();
      current.push(line);
    }
  }
  flush();
  return blocks;
}

// Podcast transcripts start a block with a timestamp: [01:02:03] or [02:03].
const TIMESTAMP = /^\[(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\]\s*/;

export function takeTimestamp(block: string): { start?: number; rest: string } {
  const m = block.match(TIMESTAMP);
  if (!m) return { rest: block };
  const h = m[1] ? Number(m[1]) : 0;
  return { start: h * 3600 + Number(m[2]) * 60 + Number(m[3]), rest: block.slice(m[0].length) };
}

export function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

/** Plain text of a Markdown block, good enough for copy/share/ask context. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^>[ \t]?\[!(?:spoiler|details|embed)\][^\n]*\n?/i, '')
    // Other callouts keep their title as text: 「> [!note] 关于译名」 reads 「关于译名」.
    .replace(/^>[ \t]?\[![a-z]+\][+-]?[ \t]*/i, '')
    // 双链 read as their words: [[目标|显示文字]] → 显示文字, [[目标#p-3]] → 目标 (lib/content/wiki.ts).
    .replace(/!?\[\[([^\]|\n]*?)(?:\|([^\]\n]*))?\]\]/g, (_, t: string, a?: string) => a ?? t.replace(/#.*$/, ''))
    .replace(/^>![ \t]?/gm, '')
    .replace(/\[\^[^\]\s]+\](?!:)/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*_`~]+/g, '')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

const CJK = /[㐀-鿿豈-﫿]/g;

export function countCjk(text: string): number {
  return (text.match(CJK) || []).length;
}
