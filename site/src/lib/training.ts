// Drills in the browser (训练场, docs/PROGRESSION.md#drills): grading, the attempt history
// (localStorage rw:drills) and what it says about skills (实测). XP from drills is derived from the
// history like every other XP, so nothing counts twice.

import { SIGN_IN } from '../config.ts';
import type { DrillQuestion } from './content/types.ts';
import { RULES, dayOf } from './progression.ts';
import { calibrationHistory } from './calibration.ts';

const KEY = 'rw:drills';

export type Answer = number | number[] | boolean | [number, number] | { text: string; rating: number };

export interface Attempt {
  id: string;
  at: string;
  /** 0–1 over the graded questions. */
  score: number;
  skills: string[];
  /** Probability answers, for calibration: stated chance (0–1) and whether it was true. */
  probs?: [number, boolean][];
  /** Interval answers: how many 90% intervals contained the truth, of how many. */
  hits?: [number, number];
  /** Only reflection questions were drawn: practice done, nothing measured (score 0, no skills). */
  ungraded?: true;
}

/** Score 0–1 for one answer, or null for ungraded questions (reflect). */
export function grade(q: DrillQuestion, a: Answer): number | null {
  switch (q.kind) {
    case 'single':
      return a === q.answer ? 1 : 0;
    case 'truefalse':
      return a === q.answer ? 1 : 0;
    case 'multi': {
      const want = new Set(q.answer as number[]);
      const got = a as number[];
      const right = got.filter((x) => want.has(x)).length;
      const wrong = got.length - right;
      return Math.max(0, (right - wrong) / want.size);
    }
    case 'probability': {
      // 1 − Brier: 1 for certainty on the right side, 0.75 for a 50/50, 0 for certainty on the wrong one.
      const p = a as number;
      return 1 - (p - (q.answer ? 1 : 0)) ** 2;
    }
    case 'interval': {
      const [lo, hi] = a as [number, number];
      return lo <= (q.answer as number) && (q.answer as number) <= hi ? 1 : 0;
    }
    case 'reflect':
      return null;
  }
}

export function attempts(): Attempt[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x) => x && typeof x.score === 'number') : [];
  } catch {
    return [];
  }
}

export function recordAttempt(a: Attempt) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...attempts(), a].slice(-5000)));
  } catch {
    /* storage unavailable: the result still shows for this attempt */
  }
}

/** XP per attempt (same order as the list): `drill` each, `drill_best` for beating your best on
 *  that drill, at most `drill_daily_max` a day. */
export function drillXp(list: Attempt[] = attempts()): number[] {
  const x = RULES.xp;
  const best = new Map<string, number>();
  const perDay = new Map<string, number>();
  return list.map((a) => {
    const prev = best.get(a.id);
    let xp = x.drill + (!a.ungraded && prev !== undefined && a.score > prev ? x.drill_best : 0);
    if (!a.ungraded) best.set(a.id, Math.max(prev ?? 0, a.score));
    const day = dayOf(Date.parse(a.at));
    const used = perDay.get(day) ?? 0;
    xp = Math.max(0, Math.min(xp, x.drill_daily_max - used));
    perDay.set(day, used + xp);
    return xp;
  });
}

export interface Tested {
  /** 0–1: the latest attempt of each drill for this skill, averaged (calibration also counts
   *  calibration answers). */
  latest: number;
  /** The same over each drill's first attempt: where the reader started. */
  first: number;
  /** Graded attempts behind it. */
  n: number;
}

/** Brier-based calibration score, 0–1: 1 is perfect, 0 is no better than always saying 50%. */
export function calibrationScore(pairs: [number, boolean][]): number | null {
  if (!pairs.length) return null;
  const brier = pairs.reduce((s, [p, y]) => s + (p - (y ? 1 : 0)) ** 2, 0) / pairs.length;
  return Math.max(0, Math.min(1, 1 - brier / 0.25));
}

/** Every probability the reader has stated, with the outcome: calibration answers from /lab/ and
 *  the feed, and probability questions in drills. */
export function probabilityRecord(list: Attempt[] = attempts()): [number, boolean][] {
  // Calibration answers: the confidence in one's own answer, and whether it was right.
  const cal = calibrationHistory().map((e) => [e.conf / 100, e.correct] as [number, boolean]);
  return [...cal, ...list.flatMap((a) => a.probs ?? [])];
}

/** Exam results seen in this browser (the backend grades them; docs/PROGRESSION.md#exams). They
 *  count towards 实测 like a drill named "exam:<id>". */
export function examResults(): Attempt[] {
  if (!SIGN_IN) return [];
  try {
    const list = JSON.parse(localStorage.getItem('rw:exams') ?? '[]');
    return Array.isArray(list) ? list.filter((x) => x && typeof x.score === 'number') : [];
  } catch {
    return [];
  }
}

export function recordExam(id: string, score: number, skills: string[]) {
  try {
    localStorage.setItem('rw:exams', JSON.stringify([...examResults(), { id: `exam:${id}`, at: new Date().toISOString(), score, skills }].slice(-100)));
  } catch {
    /* storage unavailable: the backend still has the result */
  }
}

/** 实测 per skill, from drills, exams and (for calibration) every stated probability. */
export function testedScores(list: Attempt[] = [...attempts(), ...examResults()].sort((a, b) => a.at.localeCompare(b.at))): Map<string, Tested> {
  const byDrill = new Map<string, Attempt[]>();
  for (const a of list) if (!a.ungraded) byDrill.set(a.id, [...(byDrill.get(a.id) ?? []), a]);
  const acc = new Map<string, { latest: number[]; first: number[]; n: number }>();
  for (const runs of byDrill.values()) {
    const first = runs[0];
    const last = runs[runs.length - 1];
    for (const s of last.skills) {
      const e = acc.get(s) ?? { latest: [], first: [], n: 0 };
      e.latest.push(last.score);
      e.first.push(first.score);
      e.n += runs.length;
      acc.set(s, e);
    }
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const out = new Map<string, Tested>();
  for (const [s, e] of acc) out.set(s, { latest: mean(e.latest), first: mean(e.first), n: e.n });
  // Calibration is measured by every probability stated, not only drills.
  const probs = probabilityRecord(list);
  const cs = calibrationScore(probs);
  const firstCs = calibrationScore(probs.slice(0, Math.min(probs.length, 10)));
  if (cs !== null) {
    const d = out.get('calibration');
    out.set('calibration', {
      latest: d ? (d.latest + cs) / 2 : cs,
      first: d ? (d.first + (firstCs ?? cs)) / 2 : (firstCs ?? cs),
      n: (d?.n ?? 0) + probs.length,
    });
  }
  return out;
}
