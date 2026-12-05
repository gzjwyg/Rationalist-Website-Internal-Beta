import type { LabCard } from '../../../lib/feed.ts';
import { escapeHtml as esc } from '../../store.ts';

export function labCard(c: LabCard): string {
  return `<img class="fc-img fc-lab-img" src="${esc(c.img)}" alt="" loading="lazy" decoding="async" width="960" height="600" />
    <p class="fc-kicker">实验室 · ${esc(c.section)}</p>
    <h3 class="fc-title"><a class="fc-main" href="${esc(c.url)}">${esc(c.zh)} <small lang="en">${esc(c.en)}</small></a></h3>
    <p class="fc-sum">${esc(c.pitch)}</p>`;
}
