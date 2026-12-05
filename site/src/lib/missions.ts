// Daily missions (每日任务, docs/PROGRESSION.md#daily-missions): three small goals a day, the
// same for everyone on a given day, checked against stored facts (finished pieces, drill
// attempts). They give stars, not XP, so the backend has nothing to verify.

import { dayOf, skillById } from './progression.ts';

export interface ReadFact {
  at: string;
  d?: number;
  k?: string[];
}
export interface DrillFact {
  id: string;
  at: string;
  score: number;
  /** Reflection-only practice: counts as a drill done, never as a best score. */
  ungraded?: boolean;
}

export interface Mission {
  id: string;
  zh: string;
  /** Where to go to do it. */
  href: string;
  goal: number;
  have: number;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Today's three missions: one about reading, one about a skill or a harder piece, one about
 *  training. `skills`: skill ids that have content on the site. */
export function missionsFor(day: string, skills: string[], reads: ReadFact[], drills: DrillFact[]): Mission[] {
  const h = hash(day);
  const today = (at: string) => dayOf(Date.parse(at)) === day;
  const readToday = reads.filter((r) => today(r.at));
  const drillsToday = drills.filter((a) => today(a.at));

  const two = h % 3 === 0;
  const reading: Mission = { id: two ? 'read2' : 'read1', zh: two ? '读完 2 篇' : '读完 1 篇', href: '/', goal: two ? 2 : 1, have: readToday.length };

  const featured = skills.length ? skills[(h >>> 3) % skills.length] : null;
  const second: Mission =
    featured && (h >>> 7) % 2 === 0
      ? { id: `skill-${featured}`, zh: `读一篇训练「${skillById.get(featured)?.zh ?? featured}」的`, href: '/train/', goal: 1, have: readToday.filter((r) => r.k?.includes(featured)).length }
      : { id: 'hard', zh: '读一篇 ★★★ 及以上的', href: '/library/', goal: 1, have: readToday.filter((r) => (r.d ?? 0) >= 3).length };

  // A new best needs an earlier attempt to beat.
  const bestBefore = new Map<string, number>();
  let newBest = 0;
  for (const a of drills) {
    if (a.ungraded) continue;
    const prev = bestBefore.get(a.id);
    if (today(a.at) && prev !== undefined && a.score > prev) newBest++;
    bestBefore.set(a.id, Math.max(prev ?? 0, a.score));
  }
  const canBeat = drills.some((a) => !today(a.at));
  const training: Mission =
    canBeat && (h >>> 11) % 2 === 0
      ? { id: 'best', zh: '在任一训练中刷新最好成绩', href: '/train/', goal: 1, have: newBest }
      : { id: 'drill', zh: '完成 1 次训练', href: '/train/', goal: 1, have: drillsToday.length };

  return [reading, second, training].map((m) => ({ ...m, have: Math.min(m.goal, m.have) }));
}

export const missionDone = (m: Mission) => m.have >= m.goal;
