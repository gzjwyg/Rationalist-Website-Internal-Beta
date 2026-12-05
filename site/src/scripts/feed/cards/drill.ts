import type { DrillCard } from '../../../lib/feed.ts';
import { SKILLS } from '../../../lib/progression.ts';
import { escapeHtml as esc } from '../../store.ts';

const SKILL_ZH: Record<string, string> = Object.fromEntries(SKILLS.map((s) => [s.id, s.zh]));

export function drillCard(c: DrillCard): string {
  const opts = c.kind === 'truefalse' ? ['对', '错'] : c.kind === 'single' ? c.options! : null;
  return `<p class="fc-kicker">训练题 · ${c.skills.map((s) => esc(SKILL_ZH[s] ?? s)).join(' / ')}</p>
    <p class="fc-cq">${esc(c.q)}</p>
    <div class="fc-dq" data-dq>
      ${opts
      ? `<div class="fc-dq-opts">${opts.map((o, k) => `<button type="button" data-dq-k="${k}">${esc(o)}</button>`).join('')}</div>`
      : `<p class="fc-note">这句话为真的概率是？</p><div class="fc-cal-conf" role="group" aria-label="为真的概率">${[10, 30, 50, 70, 90].map((v) => `<button type="button" data-dq-p="${v}">${v}%</button>`).join('')}</div>`
    }
    </div>
    <div class="fc-dq-res" data-dq-res hidden></div>`;
}
