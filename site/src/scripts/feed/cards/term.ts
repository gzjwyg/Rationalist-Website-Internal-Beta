import { collected } from '../../../lib/concepts.ts';
import type { TermCard } from '../../../lib/feed.ts';
import { escapeHtml as esc } from '../../store.ts';

export function termCard(c: TermCard): string {
  const id = c.id.slice(2);
  const have = c.kind === 'term' && !!collected()[id];
  return `<div class="fc-flip" data-flip role="button" tabindex="0" aria-pressed="false" aria-label="翻面看译法">
      <div class="fc-face fc-front">
        <p class="fc-kicker">术语${c.domain ? ` · ${esc(c.domain)}` : ''}${have ? '<span class="fc-have">✦ 已收集</span>' : ''}</p>
        <p class="fc-term-en" lang="en">${esc(c.en)}</p>
        <p class="fc-ask">它在本站的中文译法是？<span>点一下翻面</span></p>
      </div>
      <div class="fc-face fc-back">
        <p class="fc-kicker">本站译作</p>
        <p class="fc-term-zh">${esc(c.zh)}</p>
        ${c.note ? `<p class="fc-note">${esc(c.note)}</p>` : ''}
        ${c.avoid ? `<p class="fc-avoid">不译作：${c.avoid.map((a) => `<s>${esc(a)}</s>`).join('、')}</p>` : ''}
      </div>
    </div>
    <a class="fc-src fc-main" href="/glossary/#${esc(id)}">在术语表中查看 →</a>`;
}
