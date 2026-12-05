// Progression rules (api/progression.yaml) and the pure functions over them. Used at build time by
// pages and in the browser by src/scripts/progress.ts; the backend applies the same file.
// Design: docs/PROGRESSION.md.

import raw from '../../../api/progression.yaml';
import { SIGN_IN } from '../config.ts';

export type Material = 'paper' | 'frosted' | 'aluminium' | 'holo' | 'obsidian';

export interface LevelRule {
  level: number;
  zh: string;
  en: string;
  xp: number;
  exam?: string;
  material: Material;
  unlocks: string[];
}

export interface UnlockRule {
  zh: string;
  needs_login?: boolean;
  planned?: boolean;
}

import type { Difficulty } from './content/difficulty.ts';

export type { Difficulty };

export interface DifficultyRule {
  d: Difficulty;
  zh: string;
  en: string;
}

export interface SkillRule {
  id: string;
  zh: string;
  en: string;
  about: string;
  /** Pieces with any of these topics train this skill (unless they list `skills:` themselves). */
  topics: string[];
}

export interface Rules {
  version: number;
  timezone: string;
  xp: {
    checkin: number;
    streak_bonus: number;
    streak_bonus_max: number;
    read: { base: number; min_active_ratio: number; per_chars: number; max: number; difficulty_bonus: number[] };
    listen_per_minute: number;
    calibration: number;
    calibration_good: number;
    drill: number;
    drill_best: number;
    drill_daily_max: number;
    comment: number;
    comment_daily_max: number;
    upvote_received: number;
    upvote_daily_max: number;
    report_accepted: number;
    exam_pass: number;
  };
  difficulty: DifficultyRule[];
  skill_points: number[];
  skill_ranks: { points: number; zh: string }[];
  skills: SkillRule[];
  levels: LevelRule[];
  unlocks: Record<string, UnlockRule>;
  materials: Record<Material, { zh: string; en: string }>;
}

export const RULES = raw as Rules;
export const LEVELS = SIGN_IN ? RULES.levels : RULES.levels
  .filter((level) => !level.exam)
  .map((level) => ({ ...level, unlocks: level.unlocks.filter((id) => !RULES.unlocks[id].needs_login) }));

/** Chinese characters per minute, for reading-time estimates (as on the reading pages). */
export const CHARS_PER_MINUTE = 400;

export function levelRule(level: number): LevelRule {
  return LEVELS[Math.max(0, Math.min(level, LEVELS.length - 1))];
}

/** Highest level whose XP is reached and whose exam (if any) is passed. */
export function levelFor(xp: number, passed: ReadonlySet<string>): number {
  let level = 0;
  for (const l of LEVELS) if (xp >= l.xp && (!l.exam || passed.has(l.exam))) level = l.level;
  return level;
}

/** What the next level needs: XP still missing and the exam, if any. */
export function nextStep(xp: number, level: number): { rule: LevelRule; xpMissing: number; exam?: string } | null {
  const rule = LEVELS.find((l) => l.level === level + 1);
  if (!rule) return null;
  return { rule, xpMissing: Math.max(0, rule.xp - xp), exam: rule.exam };
}

/** Fraction of the way from this level's threshold to the next one, 0–1. */
export function levelProgress(xp: number, level: number): number {
  const cur = levelRule(level).xp;
  const next = LEVELS.find((l) => l.level === level + 1);
  if (!next) return 1;
  return Math.max(0, Math.min(1, (xp - cur) / Math.max(1, next.xp - cur)));
}

/** XP for finishing a piece with this many Chinese characters, by its parts. */
export function readXpParts(zhChars: number, d: Difficulty): { base: number; length: number; difficulty: number } {
  const r = RULES.xp.read;
  const length = Math.min(r.max - r.base, Math.floor(zhChars / r.per_chars));
  return { base: r.base, length, difficulty: r.difficulty_bonus[d] ?? 0 };
}

/** XP for finishing a piece: base + length (capped) + the difficulty bonus. */
export function readXp(zhChars: number, d: Difficulty): number {
  const p = readXpParts(zhChars, d);
  return p.base + p.length + p.difficulty;
}

export function difficultyRule(d: Difficulty): DifficultyRule {
  return RULES.difficulty[d - 1];
}

export const SKILLS = RULES.skills;
export const skillById = new Map(SKILLS.map((s) => [s.id, s]));

/** Skill points for finishing one piece of this difficulty, per skill it trains. */
export function skillPoints(d: Difficulty): number {
  return RULES.skill_points[d] ?? 0;
}

/** Rank 0–5 for this many skill points, with progress to the next rank (0–1). */
export function skillRank(points: number): { rank: number; zh: string; next: number | null; progress: number } {
  const ranks = RULES.skill_ranks;
  let rank = 0;
  for (let i = 0; i < ranks.length; i++) if (points >= ranks[i].points) rank = i;
  const next = ranks[rank + 1]?.points ?? null;
  const progress = next === null ? 1 : (points - ranks[rank].points) / (next - ranks[rank].points);
  return { rank, zh: ranks[rank].zh, next, progress };
}

export type Challenge = 'easy' | 'fit' | 'stretch' | 'hard';
export const CHALLENGE_LABEL: Record<Challenge, string> = { easy: '对你轻松', fit: '正适合你', stretch: '有点挑战', hard: '很有难度' };

/** How hard a piece is for this reader, from its difficulty and the reader's best rank among the
 *  skills it trains: a reader at rank r is comfortable up to difficulty r + 2, so a newcomer finds
 *  ★1–★2 right and ★3 a stretch. */
export function challenge(d: Difficulty, rank: number): Challenge {
  const gap = d - (rank + 2);
  return gap <= -2 ? 'easy' : gap <= 0 ? 'fit' : gap === 1 ? 'stretch' : 'hard';
}

/** Active reading seconds needed before a finished piece counts. */
export function activeSecondsNeeded(zhChars: number): number {
  return Math.round((zhChars / CHARS_PER_MINUTE) * 60 * RULES.xp.read.min_active_ratio);
}

export function listenXp(minutes: number): number {
  return Math.min(RULES.xp.read.max, Math.floor(minutes * RULES.xp.listen_per_minute));
}

/** XP for one check-in on the `streak`-th consecutive day (1 = no streak yet). */
export function checkinXp(streak: number): number {
  const x = RULES.xp;
  return x.checkin + Math.min(x.streak_bonus_max, Math.max(0, streak - 1) * x.streak_bonus);
}

export function calibrationXp(conf: number, correct: boolean): number {
  const brier = (1 - (correct ? conf : 100 - conf) / 100) ** 2;
  return RULES.xp.calibration + (brier < 0.25 ? RULES.xp.calibration_good : 0);
}

/** "YYYY-MM-DD" of a moment in the rules' timezone (Beijing time). */
export function dayOf(t: Date | number = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: RULES.timezone }).format(t);
}

/** Check-in XP and streaks over a sorted list of days. */
export function checkinTotals(days: string[]): { xp: number; streak: number } {
  let xp = 0;
  let streak = 0;
  let prev: number | null = null;
  for (const d of [...new Set(days)].sort()) {
    const t = Date.parse(d);
    streak = prev !== null && t - prev === 86400000 ? streak + 1 : 1;
    prev = t;
    xp += checkinXp(streak);
  }
  // A streak is current only if it reaches today or yesterday.
  const today = Date.parse(dayOf());
  if (prev === null || today - prev > 86400000) streak = 0;
  return { xp, streak };
}
