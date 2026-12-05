import type { FaqCard } from '../../../lib/feed.ts';
import { escapeHtml as esc, getSpoilerLevel } from '../../store.ts';

export function faqCard(c: FaqCard): string {
  const level = c.work ? getSpoilerLevel(c.work) : null;
  const locked = c.maxCh !== undefined && level !== null && level < c.maxCh;
  return `<p class="fc-kicker">问答精选</p>
    <h3 class="fc-title"><a class="fc-main" href="${esc(c.url)}">${esc(c.q)}</a></h3>
    ${locked ? `<p class="fc-sum fc-spoiler">涉及第 ${c.maxCh} 章的情节，读到那里后再看。</p>` : `<p class="fc-sum">${esc(c.a)}</p>`}`;
}
