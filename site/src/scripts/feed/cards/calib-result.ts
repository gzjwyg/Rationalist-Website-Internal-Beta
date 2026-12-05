import { escapeHtml as esc } from '../../store.ts';

import type { Question } from '../types.ts';

export function calibResult(q: Question, correct: boolean, conf: number, xp: number | null): string {
  const brier = (1 - (correct ? conf : 100 - conf) / 100) ** 2;
  return `<p class="fc-cal-v ${correct ? 'ok' : 'no'}">${correct ? '✓ 判断正确' : '✗ 判断错了'} · 答案：${q.answer ? '真' : '假'} · 你的把握 ${conf}% · Brier ${brier.toFixed(2)}${xp ? ` · <b>+${xp} 经验</b>` : xp === null ? ' · 你之前答过' : ''}</p>
    <p class="fc-note">${esc(q.note)}</p>
    <a class="fc-src" href="/lab/?calibrate=1">去实验室用表盘再测一题 →</a>`;
}
