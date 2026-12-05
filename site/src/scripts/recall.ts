// 每日回忆 on /me/ (docs/FROM_NOBODY.md § 3.3): a few collected concepts a day. Read the definition,
// pick the term. The schedule lives in lib/concepts.ts; this file draws the card. No XP: like the
// collection, it is for the reader, and finishing a round counts towards the 温故 badge.

import { escapeHtml as esc } from './store.ts';
import { answerRecall, collected, hash, recallRound, recallState, RECALL_MIN } from '../lib/concepts.ts';
import { dayOf } from '../lib/progression.ts';

export interface ConceptInfo {
  id: string;
  zh: string;
  en: string;
  domain: string;
  note: string;
}

/** Hides the term in its own definition, so the question doesn't give the answer away. */
const mask = (note: string, zh: string) => (zh ? note.split(zh).join('＿＿') : note);

/** The right term and three others, preferring the same domain; the same order all day. */
function options(c: ConceptInfo, all: ConceptInfo[], day: string): ConceptInfo[] {
  const others = all
    .filter((o) => o.id !== c.id && o.zh !== c.zh)
    .sort((a, b) => Number(b.domain === c.domain) - Number(a.domain === c.domain) || hash(day + c.id + a.id) - hash(day + c.id + b.id))
    .slice(0, 3);
  return [c, ...others].sort((a, b) => hash(day + c.id + a.id + 'o') - hash(day + c.id + b.id + 'o'));
}

export function renderRecall(el: HTMLElement, all: ConceptInfo[], onFinish: () => void) {
  const day = dayOf();
  const have = collected();
  const pool = all.filter((c) => have[c.id] && c.note);
  const head = (right: string) => `<p class="rc-head"><b>每日回忆</b><span>${right}</span></p>`;
  if (pool.length < RECALL_MIN) {
    el.innerHTML = `${head('')}<p class="rc-note">收集满 ${RECALL_MIN} 个概念后，这里每天会有几道回忆题：看释义，选概念。现在收集了 ${pool.length} 个。</p>`;
    return;
  }
  const byId = new Map(all.map((c) => [c.id, c]));

  const paint = () => {
    const round = recallRound(day, pool.map((c) => c.id));
    const ids = round.ids.filter((id) => byId.has(id));
    if (!ids.length) {
      el.innerHTML = `${head('')}<p class="rc-note">今天没有要复习的概念。答对过的概念会隔几天再回来。</p>`;
      return;
    }
    const next = ids.find((id) => !(id in round.answers));
    if (!next) {
      const right = ids.filter((id) => round.answers[id]).length;
      el.innerHTML = `${head(`${right} / ${ids.length}`)}
        <p class="rc-note">今天的回忆做完了，答对 ${right} 道。答错的明天会再出现，答对的会隔几天再回来。</p>
        <ul class="rc-done">${ids
          .map((id) => {
            const c = byId.get(id)!;
            return `<li class="${round.answers[id] ? 'is-right' : 'is-wrong'}"><span aria-hidden="true">${round.answers[id] ? '✓' : '✗'}</span><span class="sr-only">${round.answers[id] ? '答对' : '答错'}</span><a href="/glossary/#${esc(c.id)}">${esc(c.zh)}</a></li>`;
          })
          .join('')}</ul>`;
      return;
    }
    const c = byId.get(next)!;
    const n = ids.indexOf(next) + 1;
    el.innerHTML = `${head(`第 ${n} / ${ids.length} 题`)}
      <blockquote class="rc-q">${esc(mask(c.note, c.zh))}</blockquote>
      <p class="rc-ask" id="rc-ask">这说的是哪个概念？</p>
      <div class="rc-opts" role="group" aria-labelledby="rc-ask">${options(c, all, day)
        .map((o) => `<button type="button" class="rc-opt" data-id="${esc(o.id)}">${esc(o.zh)}</button>`)
        .join('')}</div>
      <p class="rc-fb" role="status"></p>`;
    el.querySelectorAll<HTMLButtonElement>('.rc-opt').forEach((b) =>
      b.addEventListener('click', () => {
        const right = b.dataset.id === c.id;
        answerRecall(day, c.id, right);
        el.querySelectorAll<HTMLButtonElement>('.rc-opt').forEach((x) => {
          x.disabled = true;
          if (x.dataset.id === c.id) x.classList.add('is-right');
        });
        if (!right) b.classList.add('is-wrong');
        const last = Object.keys(recallState().round?.answers ?? {}).length >= ids.length;
        const fb = el.querySelector<HTMLElement>('.rc-fb')!;
        fb.innerHTML = `<span>${right ? '答对了。' : `是「${esc(c.zh)}」（<span lang="en">${esc(c.en)}</span>）。`}</span> <a href="/glossary/#${esc(c.id)}">看术语表</a>
          <button type="button" class="btn" data-rc-next>${last ? '看结果' : '下一题'}</button>`;
        const go = fb.querySelector<HTMLButtonElement>('[data-rc-next]')!;
        go.addEventListener('click', () => {
          paint();
          el.querySelector<HTMLElement>('.rc-opt, a')?.focus();
          if (last) onFinish();
        });
        go.focus();
      }),
    );
  };
  paint();
}
