import { answerDay, recordCalibration } from '../../lib/calibration.ts';
import { collect } from '../../lib/concepts.ts';
import type { DrillCard } from '../../lib/feed.ts';
import { calibrationXp } from '../../lib/progression.ts';
import { refreshProgress } from '../progress.ts';
import { copyText, escapeHtml as esc, save, toast } from '../store.ts';

import { titleOf, urlOf } from './card-info.ts';
import { calibResult } from './cards/calib-result.ts';
import { cards, store } from './state.ts';
import type { CalibCard } from './types.ts';

export interface ActionContext {
  list: HTMLElement;
  reduced: boolean;
  start: (seed?: string) => Promise<void>;
  freshSeed: (extra?: string) => string;
  seed: () => string;
}

export function initActions(ctx: ActionContext) {
  const { list, reduced, start, freshSeed } = ctx;
  // ---- actions
  function setPressed(el: HTMLElement, act: string, on: boolean, label: string) {
    const b = el.querySelector<HTMLButtonElement>(`[data-act="${act}"]`);
    if (!b) return;
    b.setAttribute('aria-pressed', String(on));
    b.querySelector('span')!.textContent = label;
  }

  function like(el: HTMLElement, force?: boolean) {
    const c = cards.get(el);
    if (!c) return;
    const likes = store.likes();
    const on = force ?? !likes[c.id];
    if (on) likes[c.id] = { t: c.t, topics: c.t === 'piece' ? c.topics : undefined };
    else delete likes[c.id];
    save('feed:likes', likes);
    setPressed(el, 'like', on, on ? '已赞' : '赞');
    if (on) el.classList.add('is-liked');
    else el.classList.remove('is-liked');
  }

  function toggleSave(el: HTMLElement) {
    const c = cards.get(el);
    if (!c) return;
    const saves = store.saves();
    const on = !saves[c.id];
    if (on) saves[c.id] = { t: c.t, title: titleOf(c), url: urlOf(c), at: Date.now() };
    else delete saves[c.id];
    save('feed:saves', saves);
    setPressed(el, 'save', on, on ? '已收藏' : '收藏');
    toast(on ? '已收藏，在「我的进度」里能找到' : '已取消收藏');
  }

  async function share(el: HTMLElement) {
    const c = cards.get(el);
    if (!c) return;
    const url = new URL(urlOf(c), location.href).href;
    const nav = navigator as Navigator & { share?: (d: { title: string; url: string }) => Promise<void> };
    if (nav.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await nav.share({ title: titleOf(c), url });
        return;
      } catch {
        /* cancelled: fall back to copying */
      }
    }
    toast((await copyText(url)) ? '链接已复制' : '复制失败');
  }

  function hide(el: HTMLElement) {
    const c = cards.get(el);
    if (!c) return;
    const hidden = [...store.hidden(), c.id].slice(-500);
    save('feed:hidden', hidden);
    el.classList.add('is-hidden');
    el.insertAdjacentHTML('beforeend', `<div class="fc-undo"><span>不再显示这张卡片</span><button type="button" data-act="undo">撤销</button></div>`);
  }
  function undo(el: HTMLElement) {
    const c = cards.get(el);
    if (!c) return;
    save('feed:hidden', [...store.hidden()].filter((x) => x !== c.id));
    el.classList.remove('is-hidden');
    el.querySelector('.fc-undo')?.remove();
  }

  function heart(el: HTMLElement, x: number, y: number) {
    if (reduced) return;
    const r = el.getBoundingClientRect();
    const h = document.createElement('span');
    h.className = 'fc-heart';
    h.textContent = '♥';
    h.style.left = `${x - r.left}px`;
    h.style.top = `${y - r.top}px`;
    el.append(h);
    window.setTimeout(() => h.remove(), 800);
  }

  // A drill question in the feed: graded at once, with the explanation and the way to the drill.
  function drillAnswer(el: HTMLElement, b: HTMLButtonElement) {
    const c = cards.get(el) as DrillCard;
    const box = el.querySelector<HTMLElement>('[data-dq]')!;
    if (box.dataset.done) return;
    box.dataset.done = '1';
    let good: boolean;
    let verdict: string;
    if (b.dataset.dqP) {
      const p = Number(b.dataset.dqP) / 100;
      const score = 1 - (p - (c.answer ? 1 : 0)) ** 2;
      good = score >= 0.75;
      verdict = `${c.answer ? '为真' : '为假'} · 你给了 ${Math.round(p * 100)}% · 得分 ${Math.round(score * 100)}%`;
    } else {
      const k = Number(b.dataset.dqK);
      good = c.kind === 'truefalse' ? (k === 0) === c.answer : k === c.answer;
      verdict = good ? '✓ 正确' : '✗ 不对';
      box.querySelectorAll<HTMLButtonElement>('[data-dq-k]').forEach((x) => {
        const kk = Number(x.dataset.dqK);
        const right = c.kind === 'truefalse' ? (kk === 0) === c.answer : kk === c.answer;
        if (right) x.classList.add('is-right');
        else if (x === b) x.classList.add('is-wrong');
      });
    }
    box.querySelectorAll('button').forEach((x) => ((x as HTMLButtonElement).disabled = true));
    b.setAttribute('aria-pressed', 'true');
    const res = el.querySelector<HTMLElement>('[data-dq-res]')!;
    res.innerHTML = `<p class="fc-cal-v ${good ? 'ok' : 'no'}">${verdict}</p>${c.explain ? `<p class="fc-note">${esc(c.explain)}</p>` : ''}<a class="fc-src" href="${esc(c.url)}">做完整训练《${esc(c.drill)}》→</a>`;
    res.hidden = false;
    if (good) navigator.vibrate?.(12);
  }

  // Calibration quiz state per card.
  function calib(el: HTMLElement, b: HTMLButtonElement) {
    const box = el.querySelector<HTMLElement>('.fc-cal')!;
    const c = cards.get(el) as CalibCard;
    if (b.dataset.ans) {
      box.querySelectorAll('[data-ans]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      const go = box.querySelector<HTMLButtonElement>('[data-submit]')!;
      go.disabled = false;
      go.textContent = '提交判断';
    } else if (b.dataset.conf) box.querySelectorAll('[data-conf]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    else if (b.dataset.submit !== undefined) {
      const ans = box.querySelector('[data-ans][aria-pressed="true"]')?.getAttribute('data-ans');
      if (!ans) return;
      const conf = Number(box.querySelector('[data-conf][aria-pressed="true"]')?.getAttribute('data-conf') ?? 70);
      const correct = (ans === 'true') === c.q.answer;
      const xp = calibrationXp(conf, correct);
      recordCalibration({ q: c.q.id, conf, correct, t: answerDay() });
      box.hidden = true;
      const res = el.querySelector<HTMLElement>('.fc-cal-res')!;
      res.innerHTML = calibResult(c.q, correct, conf, xp);
      res.hidden = false;
      toast(`+${xp} 经验 · 校准`);
      refreshProgress();
    }
  }

  list.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const el = t.closest<HTMLElement>('.fc');
    if (!el) return;
    if (t.closest('[data-reseed]')) return void start(freshSeed(':' + Math.random().toString(36).slice(2, 6)));
    if (t.closest('[data-unhide]')) {
      save('feed:hidden', []);
      toast('已恢复隐藏的卡片');
      return void start(ctx.seed());
    }
    const b = t.closest<HTMLButtonElement>('button');
    const act = b?.dataset.act;
    if (act === 'like') like(el);
    else if (act === 'save') toggleSave(el);
    else if (act === 'share') void share(el);
    else if (act === 'hide') hide(el);
    else if (act === 'undo') undo(el);
    else if (b && el.classList.contains('fc-calib')) calib(el, b);
    else if (b && el.classList.contains('fc-drill')) drillAnswer(el, b);
    else if (t.closest('[data-flip]') && !t.closest('a')) flip(t.closest<HTMLElement>('[data-flip]')!);
  });
  list.addEventListener('keydown', (e) => {
    const f = (e.target as HTMLElement).closest<HTMLElement>('[data-flip]');
    if (f && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      flip(f);
    }
  });
  function flip(f: HTMLElement) {
    const on = !f.classList.contains('is-flipped');
    f.classList.toggle('is-flipped', on);
    f.setAttribute('aria-pressed', String(on));
    // Seeing the answer collects the concept (lib/concepts.ts).
    const c = cards.get(f.closest<HTMLElement>('.fc')!);
    if (on && c?.t === 'term' && c.kind === 'term') {
      const n = collect(c.id.slice(2));
      if (n) toast(`✦ 收入概念图鉴 · 第 ${n} 个`);
    }
  }
  // Double-tap to like on cards that do not navigate when tapped.
  list.addEventListener('dblclick', (e) => {
    const t = e.target as HTMLElement;
    const el = t.closest<HTMLElement>('.fc-quote, .fc-term, .fc-calib');
    if (!el || t.closest('a, button')) return;
    window.getSelection()?.removeAllRanges();
    like(el, true);
    heart(el, (e as MouseEvent).clientX, (e as MouseEvent).clientY);
  });

  return { like, toggleSave };
}
