import type { QuoteCard } from '../../../lib/feed.ts';
import { escapeHtml as esc } from '../../store.ts';

export function quoteCard(c: QuoteCard): string {
  return `<p class="fc-kicker">摘录 · ${c.parent ? `${esc(c.parent)} · ` : ''}《${esc(c.from)}》第 ${c.n} 段</p>
    <blockquote class="fc-q">${esc(c.zh)}</blockquote>
    ${c.en ? `<p class="fc-qen" lang="en">${esc(c.en)}</p>` : ''}
    <a class="fc-src fc-main" href="${esc(c.url)}">读这一段的上下文 →</a>`;
}
