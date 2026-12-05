import type { DirCard } from '../../../lib/feed.ts';
import { escapeHtml as esc } from '../../store.ts';

const DIR_STATUS: Record<string, string> = { complete: '已完结', ongoing: '连载中', partial: '部分', stalled: '停更' };

export function dirCard(c: DirCard): string {
  return `<p class="fc-kicker">其他平台的中文译本 · ${esc(c.platform)}</p>
    <h3 class="fc-title"><a class="fc-main" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)} ↗</a></h3>
    ${c.en ? `<p class="fc-en" lang="en">${esc(c.en)}</p>` : ''}
    <p class="fc-sum">${[c.translator ? `译者：${esc(c.translator)}` : '', c.coverage ? esc(c.coverage) : '', DIR_STATUS[c.status] ?? ''].filter(Boolean).join(' · ')}</p>`;
}
