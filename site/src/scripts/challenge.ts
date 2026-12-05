// "How hard is this for me": marks every difficulty badge on the page (components/Difficulty.astro
// and feed cards) with 对你轻松 / 正适合你 / 有点挑战 / 很有难度, from the reader's skill ranks
// (docs/PROGRESSION.md#difficulty). Ranks come from this browser's finished pieces.

import { localSkillPoints } from './progress.ts';
import { CHALLENGE_LABEL, challenge, skillRank } from '../lib/progression.ts';
import type { Difficulty } from '../lib/progression.ts';

let ranks: Map<string, number> | null = null;

/** The reader's best rank among these skills (or across all skills when there are none). */
export function readerRank(skills: string[]): number {
  ranks ??= new Map([...localSkillPoints()].map(([id, p]) => [id, skillRank(p).rank]));
  const own = skills.map((id) => ranks!.get(id) ?? 0);
  // Pieces that train no listed skill are judged by the reader's best skill.
  return own.length ? Math.max(...own) : Math.max(0, ...ranks.values());
}

/** Fills in the "for you" part of the badges under `root`. */
export function markChallenges(root: ParentNode = document) {
  for (const el of root.querySelectorAll<HTMLElement>('.diff[data-d]:not([data-vs-done])')) {
    const c = challenge(Number(el.dataset.d) as Difficulty, readerRank((el.dataset.skills ?? '').split(' ').filter(Boolean)));
    const vs = el.querySelector<HTMLElement>('[data-vs]');
    el.dataset.vsDone = '';
    el.dataset.vs = c;
    if (!vs) continue;
    vs.textContent = CHALLENGE_LABEL[c];
    vs.hidden = false;
  }
}

/** After a piece counts, ranks may have changed. */
document.addEventListener('rw:credit', () => {
  ranks = null;
  document.querySelectorAll<HTMLElement>('.diff[data-vs-done]').forEach((el) => delete el.dataset.vsDone);
  markChallenges();
});
