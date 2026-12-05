// 概念图鉴: glossary concepts (kind: term) the reader has looked up, collected the first time their
// popover opens on a reading page or their card flips in the feed. Kept in rw:concepts as
// { <term id>: <first seen, ISO time> }. A keepsake: it gives no XP.

const KEY = 'rw:concepts';

export function collected(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** Adds a concept; returns how many are collected if it was new, otherwise null. */
export function collect(id: string): number | null {
  const all = collected();
  if (all[id]) return null;
  all[id] = new Date().toISOString();
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    return null;
  }
  return Object.keys(all).length;
}

// ---- 每日回忆: a few collected concepts a day ------------------------------------------------
// Read a concept's definition, pick the term. Concepts come back on a Leitner schedule: one
// answered right waits longer before it is asked again, one answered wrong comes back tomorrow.
// Kept in rw:recall. A keepsake like the collection: no XP.

const RECALL_KEY = 'rw:recall';
/** Days to wait before asking again, by box (0 = new or last answered wrong). */
const WAIT = [0, 1, 3, 7, 14];
export const RECALL_PER_DAY = 5;
/** Fewer than this many collected concepts with a definition and there is nothing to play. */
export const RECALL_MIN = 4;

export interface RecallState {
  /** Rounds finished, by day (YYYY-MM-DD). */
  days: Record<string, { right: number; total: number }>;
  /** Per concept: Leitner box and the day it was last asked. */
  cards: Record<string, { box: number; last: string }>;
  /** Today's round, fixed when it starts so a reload asks the same questions. */
  round?: { day: string; ids: string[]; answers: Record<string, boolean> };
}

export function recallState(): RecallState {
  try {
    const v = JSON.parse(localStorage.getItem(RECALL_KEY) ?? '{}');
    const obj = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
    const r = v?.round;
    return {
      days: obj(v?.days) as RecallState['days'],
      cards: obj(v?.cards) as RecallState['cards'],
      round: r && typeof r.day === 'string' && Array.isArray(r.ids) ? { day: r.day, ids: r.ids, answers: obj(r.answers) as Record<string, boolean> } : undefined,
    };
  } catch {
    return { days: {}, cards: {} };
  }
}

function saveRecall(s: RecallState): void {
  try {
    localStorage.setItem(RECALL_KEY, JSON.stringify(s));
  } catch {
    /* storage blocked: today's answers are not remembered */
  }
}

/** Days on which a round was finished, for the 温故 badge. */
export const recallDays = (): number => Object.keys(recallState().days).length;

/** A small stable hash, so a day's question order and options stay the same on reload. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Today's round: collected concepts that are due, lowest box and longest wait first. The same
 *  round comes back all day, answered or not. */
export function recallRound(day: string, ids: string[]): NonNullable<RecallState['round']> {
  const s = recallState();
  // An empty round is picked again: concepts collected later in the day can still come up.
  if (s.round?.day === day && s.round.ids.length) return s.round;
  const { cards } = s;
  const due = ids.filter((id) => {
    const c = cards[id];
    return !c || daysBetween(c.last, day) >= WAIT[Math.min(c.box, WAIT.length - 1)];
  });
  const picked = due
    .sort((a, b) => (cards[a]?.box ?? 0) - (cards[b]?.box ?? 0) || (cards[a]?.last ?? '').localeCompare(cards[b]?.last ?? '') || hash(day + a) - hash(day + b))
    .slice(0, RECALL_PER_DAY);
  s.round = { day, ids: picked, answers: {} };
  saveRecall(s);
  return s.round;
}

/** Records one answer of today's round: right moves the concept up a box, wrong sends it back to
 *  the first. When the round is complete, the day counts for the badge. */
export function answerRecall(day: string, id: string, right: boolean): void {
  const s = recallState();
  if (s.round?.day !== day || !s.round.ids.includes(id) || id in s.round.answers) return;
  const box = s.cards[id]?.box ?? 0;
  s.cards[id] = { box: right ? Math.min(box + 1, WAIT.length - 1) : 0, last: day };
  s.round.answers[id] = right;
  const answered = Object.values(s.round.answers);
  if (answered.length === s.round.ids.length) s.days[day] = { right: answered.filter(Boolean).length, total: answered.length };
  saveRecall(s);
}
