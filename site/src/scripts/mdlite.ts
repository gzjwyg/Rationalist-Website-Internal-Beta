// A deliberately small Markdown renderer for AI answers and readers' comments. Everything is escaped
// first, then a few safe constructs are re-introduced, so model output can
// never inject HTML.
//
// Supported: paragraphs, - / * / 1. lists, > quotes, ### headings (as bold),
// **bold**, *italic*, `code`, [text](http… or /path) links, and [n] citation markers.

import { escapeHtml } from './store.ts';

function inline(s: string, citeHref: ((n: number) => string) | null): string {
  const html = escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/(?!\/))[^\s)]+)\)/g, (_m, text: string, href: string) => {
      const external = href.startsWith('http');
      return `<a href="${href}"${external ? ' target="_blank" rel="noopener nofollow ugc"' : ''}>${text}</a>`;
    });
  if (!citeHref) return html;
  return html.replace(/\[(\d{1,2})\](?!\()/g, (_m, n: string) => `<a class="cite-ref" href="${citeHref(Number(n))}" data-cite="${n}">[${n}]</a>`);
}

/** Readers' comments: the same small subset, without citation markers. */
export function renderComment(md: string): string {
  return renderAnswer(md, null);
}

export function renderAnswer(md: string, citeHref: ((n: number) => string) | null): string {
  const out: string[] = [];
  const blocks = md.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const raw of blocks) {
    const block = raw.trim();
    if (!block) continue;
    const lines = block.split('\n');
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
      out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ''), citeHref)}</li>`).join('')}</ul>`);
    } else if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      out.push(`<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ''), citeHref)}</li>`).join('')}</ol>`);
    } else if (lines.every((l) => /^\s*>/.test(l))) {
      out.push(`<blockquote>${inline(lines.map((l) => l.replace(/^\s*>\s?/, '')).join(' '), citeHref)}</blockquote>`);
    } else if (/^#{1,6}\s/.test(block) && lines.length === 1) {
      out.push(`<p><strong>${inline(block.replace(/^#+\s*/, ''), citeHref)}</strong></p>`);
    } else {
      out.push(`<p>${lines.map((l) => inline(l, citeHref)).join('<br>')}</p>`);
    }
  }
  return out.join('');
}

/** Plain-text version for "copy answer". */
export function answerToText(md: string): string {
  return md.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim();
}
