import { calibrationHistory } from '../../../lib/calibration.ts';
import { escapeHtml as esc } from '../../store.ts';

import type { CalibCard } from '../types.ts';
import { calibResult } from './calib-result.ts';

export function calibCard(c: CalibCard): string {
  const past = calibrationHistory().find((e) => e.q === c.q.id);
  return `<p class="fc-kicker">测一测 · 你有几成把握？</p>
    <p class="fc-cq">「${esc(c.q.text)}」</p>
    <div class="fc-cal" data-q="${esc(c.q.id)}"${past ? ' hidden' : ''}>
      <div class="fc-cal-row" role="group" aria-label="判断"><button type="button" data-ans="true" aria-pressed="false">真</button><button type="button" data-ans="false" aria-pressed="false">假</button></div>
      <div class="fc-cal-conf" role="group" aria-label="把握">${[55, 70, 85, 99].map((v) => `<button type="button" data-conf="${v}" aria-pressed="${v === 70}">${v}%</button>`).join('')}</div>
      <button type="button" class="btn primary fc-cal-go" data-submit disabled>先选 真 或 假</button>
    </div>
    <div class="fc-cal-res" ${past ? '' : 'hidden'}>${past ? calibResult(c.q, past.correct, past.conf, null) : ''}</div>`;
}
