import type { PieceCard } from '../../../lib/feed.ts';
import type { Difficulty } from '../../../lib/progression.ts';
import { difficultyRule } from '../../../lib/progression.ts';
import { escapeHtml as esc } from '../../store.ts';

const KIND_LABEL = { article: '文章', chapter: '小说', episode: '播客' } as const;
const STATUS_LABEL: Record<string, string> = { machine_draft: '机翻草稿', reviewed: '已校对', polished: '已精修', unverified: '待核对' };

import type { Progress } from '../state.ts';
import { readShare } from '../state.ts';

export function pieceCard(c: PieceCard, progress: Progress): string {
  const share = readShare(progress, c.url);
  const meta = [
    `<span class="fc-kind k-${c.kind}">${KIND_LABEL[c.kind]}</span>`,
    c.parent ? esc(c.parent) : '',
    c.kind === 'chapter' && c.num ? `第 ${c.num} 章` : '',
    `${c.min} 分钟`,
  ].filter(Boolean);
  const img = c.img
    ? `<img class="fc-img" src="${esc(c.img.src)}" alt="${esc(c.img.alt)}" loading="lazy" decoding="async"${c.img.w ? ` width="${c.img.w}" height="${c.img.h}"` : ''} />`
    : '';
  const prog =
    share >= 0.9
      ? '<p class="fc-read">✓ 已读</p>'
      : share > 0
        ? `<p class="fc-read"><span class="fc-bar"><i style="width:${Math.round(share * 100)}%"></i></span>读到 ${Math.round(share * 100)}%</p>`
        : '';
  const dr = difficultyRule(c.d as Difficulty);
  const diff = `<span class="diff d-${c.d}" data-d="${c.d}" data-skills="${esc(c.skills.join(' '))}" title="难度 ${c.d}/5 · ${dr.zh}"><span class="diff-stars" aria-hidden="true">${'★'.repeat(c.d)}<i>${'★'.repeat(5 - c.d)}</i></span><span class="diff-label">${dr.zh}</span><span class="diff-vs" data-vs hidden></span></span>`;
  return `<p class="fc-meta">${meta.join('<b>·</b>')}<span class="badge ${c.status}">${STATUS_LABEL[c.status] ?? ''}</span>${c.example ? '<span class="badge example">示例</span>' : ''}</p>
    <h3 class="fc-title"><a class="fc-main" href="${esc(c.url)}">${esc(c.title)}</a></h3>
    ${c.en ? `<p class="fc-en" lang="en">${esc(c.en)}</p>` : ''}
    ${img}
    <p class="fc-sum">${esc(c.sum)}</p>
    <p class="fc-diff">${diff}${c.xp && share < 0.9 ? `<span class="xp-reward">+${c.xp} 经验</span>` : ''}</p>
    ${c.topics.length ? `<p class="fc-tags">${c.topics.map((t) => `<span>#${esc(t)}</span>`).join('')}</p>` : ''}
    ${prog}`;
}
