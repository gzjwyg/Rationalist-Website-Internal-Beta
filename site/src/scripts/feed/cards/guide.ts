import type { GuideCard } from '../../../lib/feed.ts';
import { escapeHtml as esc } from '../../store.ts';

export function guideCard(c: GuideCard): string {
  return `<p class="fc-kicker">阅读指南</p>
    <p class="fc-why">“${esc(c.why)}”</p>
    <h3 class="fc-title"><a class="fc-main" href="${esc(c.url)}">${esc(c.title)}</a></h3>
    ${c.sum ? `<p class="fc-sum">${esc(c.sum)}</p>` : ''}
    <ol class="fc-steps">${c.items.map((i) => `<li>${esc(i.title)} <small>${esc(i.kind)}</small></li>`).join('')}</ol>`;
}
