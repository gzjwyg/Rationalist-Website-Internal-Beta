// 训练场 (/train/): fills in each skill's two meters — 熟练 from finished pieces, 实测 from drills
// and calibration (with a tick where you started) — the best score of each drill, and the next
// unread piece at the right difficulty for that skill.

import { escapeHtml as esc, getProgress, readChapters } from './store.ts';
import { hasRead, localSkillPoints } from './progress.ts';
import { markChallenges } from './challenge.ts';
import { attempts, examResults, testedScores } from '../lib/training.ts';
import { RULES, challenge, difficultyRule, skillRank } from '../lib/progression.ts';
import type { Difficulty } from '../lib/progression.ts';

type Reading = Record<string, { key: string; url: string; title: string; d: number; w?: string; n?: number }[]>;

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Fills a skill's two meters (熟练 and 实测) inside `card`. */
export function paintMeters(card: HTMLElement, id: string, points: Map<string, number>, tested: ReturnType<typeof testedScores>) {
  const top = RULES.skill_ranks[RULES.skill_ranks.length - 1].points;
  const p = points.get(id) ?? 0;
  const r = skillRank(p);
  const $ = (sel: string) => card.querySelector<HTMLElement>(sel)!;
  $('[data-read-bar]').style.width = `${Math.min(100, ((r.rank + r.progress) / (RULES.skill_ranks.length - 1)) * 100)}%`;
  $('[data-read-v]').textContent = `${r.zh} · ${p}${r.next ? `/${r.next}` : `/${top}`}`;
  const t = tested.get(id);
  if (t) {
    $('[data-test-bar]').style.width = pct(t.latest);
    const first = $('[data-test-first]');
    first.style.left = pct(t.first);
    first.hidden = t.n < 2;
    first.title = `起点 ${pct(t.first)}`;
    const d = Math.round((t.latest - t.first) * 100);
    $('[data-test-v]').innerHTML = `${pct(t.latest)}${t.n >= 2 && d ? ` <span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'}${Math.abs(d)}</span>` : ''} <small>${t.n} 次</small>`;
    card.classList.add('has-test');
  }
  return { rank: r.rank, tested: t };
}

/** Best scores on the drill and exam links under `root`. */
export function paintBests(root: HTMLElement) {
  const runs = attempts();
  for (const el of root.querySelectorAll<HTMLElement>('[data-drill-id]')) {
    const mine = runs.filter((a) => a.id === el.dataset.drillId);
    const out = el.querySelector<HTMLElement>('[data-drill-best]');
    if (!out || !mine.length) continue;
    const scored = mine.filter((a) => !a.ungraded);
    out.textContent = scored.length ? `最好 ${pct(Math.max(...scored.map((a) => a.score)))} · 练过 ${mine.length} 次` : `练过 ${mine.length} 次`;
    el.classList.add('is-done');
  }
  const exams = examResults();
  for (const el of root.querySelectorAll<HTMLElement>('[data-exam-id]')) {
    const mine = exams.filter((a) => a.id === `exam:${el.dataset.examId}`);
    const out = el.querySelector<HTMLElement>('[data-exam-best]');
    if (!out || !mine.length) continue;
    out.textContent = `最好 ${pct(Math.max(...mine.map((a) => a.score)))} · 考过 ${mine.length} 次`;
    el.classList.add('is-done');
  }
}

export function initTrain(root: HTMLElement, reading: Reading) {
  const points = localSkillPoints();
  const tested = testedScores();

  for (const card of root.querySelectorAll<HTMLElement>('[data-skill]')) {
    const id = card.dataset.skill!;
    const { rank, tested: t } = paintMeters(card, id, points, tested);
    const gap = card.querySelector<HTMLElement>('[data-gap]')!;
    if (rank >= 2 && (!t || t.latest < 0.6)) {
      gap.textContent = t ? '读得不少，实测还跟不上：练一练？' : '读得不少，还没测过：来一次实测？';
      gap.hidden = false;
    } else if (t && t.latest >= 0.8 && rank <= 1) {
      gap.textContent = '实测不错：读几篇更难的，把熟练也提上来。';
      gap.hidden = false;
    }

    // The next piece for this skill: unread, as close to "正适合你" as possible and, among those,
    // the highest tier that still fits (the skill page's 你在这里). A novel is entered at chapter 1
    // or continued from the last chapter read, never in the middle.
    const inOrder = (x: Reading[string][number]) => !x.w || !x.n || x.n === 1 || readChapters(x.w).has(x.n - 1);
    const cands = (reading[id] ?? []).filter((x) => !hasRead(x.key) && !((getProgress(x.url)?.block ?? 0) > 0) && inOrder(x));
    const order = { fit: 0, stretch: 1, easy: 2, hard: 3 } as const;
    const fitness = (x: { d: number }) => challenge(x.d as Difficulty, rank);
    // Within a band: the hardest that is still fit (or easy), the gentlest that is a stretch (or hard).
    const harderFirst = (x: { d: number }) => fitness(x) === 'fit' || fitness(x) === 'easy';
    const pick = cands.sort((a, b) => order[fitness(a)] - order[fitness(b)] || (harderFirst(a) ? b.d - a.d : a.d - b.d))[0];
    const link = card.querySelector<HTMLAnchorElement>('[data-next-read]')!;
    if (pick) {
      const dr = difficultyRule(pick.d as Difficulty);
      link.href = pick.url;
      link.innerHTML = `<small>下一篇</small><b>${esc(pick.title)}</b><span class="diff d-${pick.d}" data-d="${pick.d}" data-skills="${id}"><span class="diff-stars" aria-hidden="true">${'★'.repeat(pick.d)}<i>${'★'.repeat(5 - pick.d)}</i></span><span class="diff-label">${dr.zh}</span><span class="diff-vs" data-vs hidden></span></span>`;
      link.hidden = false;
    }
  }
  paintBests(root);
  markChallenges(root);
}
