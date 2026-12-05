import { collect } from '../../lib/concepts.ts';
import { getPref } from '../prefs.ts';

import type { ReaderContext } from './context.ts';
import { $, esc, placeBelow } from './dom.ts';
interface TermInfo {
  zh: string;
  en: string;
  note: string;
  avoid: string[];
  status: string;
  /** A concept (kind: term), collected into 概念图鉴 when first looked up. */
  concept: boolean;
}

export function init(ctx: ReaderContext) {
  const { reader, popover } = ctx;
  const pop = popover.el;
  // ---- glossary popovers ---------------------------------------------------------
  let terms: Record<string, TermInfo> = {};
  try {
    terms = JSON.parse($('#term-data')?.textContent || '{}');
  } catch {
    /* ignore */
  }
  const showTerm = (el: HTMLElement) => {
    if (getPref('terms') === 'off') return;
    const id = el.dataset.term!;
    const t = terms[id];
    if (!t) return;
    const surface = el.textContent ?? '';
    const avoided = t.avoid.includes(surface);
    pop.innerHTML =
      `<div><span class="pz">${esc(t.zh)}</span><span class="pe" lang="en">${esc(t.en)}</span></div>` +
      (avoided ? `<p class="avoid">此处原文用了「${esc(surface)}」，本站统一译作「${esc(t.zh)}」。</p>` : '') +
      (t.note ? `<p>${esc(t.note)}</p>` : '') +
      `<p><a href="/glossary/#${esc(id)}">在术语表中查看${t.status === 'proposed' ? '（译法待定）' : ''}</a></p>`;
    // First look-up of a concept: it joins the reader's collection.
    const n = t.concept ? collect(id) : null;
    if (n) {
      pop.insertAdjacentHTML('beforeend', `<p class="pop-collect">✦ 收入概念图鉴 · 第 ${n} 个 <a href="/me/#concepts">看图鉴</a></p>`);
      el.classList.add('just-collected');
      window.setTimeout(() => el.classList.remove('just-collected'), 1200);
    }
    placeBelow(pop, el);
  };
  // With 术语提示 off, terms are plain text: no Tab stop, no button role.
  const termStops = () => {
    const on = getPref('terms') !== 'off';
    for (const t of reader.querySelectorAll<HTMLElement>('.term')) {
      if (on) {
        t.tabIndex = 0;
        t.setAttribute('role', 'button');
      } else {
        t.removeAttribute('tabindex');
        t.removeAttribute('role');
      }
    }
  };
  termStops();
  document.addEventListener('rw:pref', (e) => (e as CustomEvent<{ name: string }>).detail.name === 'terms' && termStops());
  reader.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.term');
    if (el) {
      e.stopPropagation();
      if (!(popover.hoverFrom === el && !pop.hidden)) showTerm(el);
      popover.pinned = true;
    }
  });
  reader.addEventListener('keydown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.term');
    if (el && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      showTerm(el);
      popover.pinned = true;
    }
  });

  ctx.popover.showTerm = showTerm;

}
