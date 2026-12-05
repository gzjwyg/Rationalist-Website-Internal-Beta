// Difficulty (1–5) and the skills a piece trains (docs/PROGRESSION.md#difficulty). Editors may set
// both in meta.yaml or work.yaml; otherwise they are estimated here at build time. Kept free of the
// rules import so `npm run check:content` can run it under plain Node; the skill list is passed in.

import type { PieceKind } from './kinds.ts';

export type Difficulty = 1 | 2 | 3 | 4 | 5;

export interface DifficultyInfo {
  d: Difficulty;
  by: 'editor' | 'estimate';
  /** What the estimate is made of, shown on hover: 「约 6,200 字 · 12 个概念 · 含公式」. */
  why: string[];
}

export interface Signals {
  kind: PieceKind;
  /** Chinese characters. */
  chars: number;
  /** Distinct glossary concepts (kind: term) used. */
  concepts: number;
  math: boolean;
  /** Distinct other pieces of ours it links to: things the reader is expected to know. */
  links: number;
}

export const isDifficulty = (v: unknown): v is Difficulty => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5;

/** 1 + length (0–2) + concept density (0–2) + maths (1) + prerequisites (0.5), rounded; fiction
 *  reads half a step easier than an essay of the same length. */
export function estimateDifficulty(s: Signals): DifficultyInfo {
  const length = s.chars < 1500 ? 0 : s.chars < 4000 ? 0.5 : s.chars < 8000 ? 1 : s.chars < 15000 ? 1.5 : 2;
  const per1k = s.concepts / Math.max(1, s.chars / 1000);
  const density = (per1k < 1 ? 0 : per1k < 2 ? 0.5 : per1k < 4 ? 1 : 1.5) + (s.concepts >= 15 ? 0.5 : 0);
  const score = 1 + length + density + (s.math ? 1 : 0) + (s.links >= 3 ? 0.5 : 0) - (s.kind === 'chapter' ? 0.5 : 0);
  const d = Math.max(1, Math.min(5, Math.round(score))) as Difficulty;
  const why = [`约 ${s.chars.toLocaleString('en-US')} 字`];
  if (s.concepts) why.push(`${s.concepts} 个概念`);
  if (s.math) why.push('含公式');
  if (s.links >= 3) why.push(`引用 ${s.links} 篇站内文章`);
  return { d, by: 'estimate', why };
}

/** The skills sharing one of these topics. */
export function skillsForTopics(topics: string[], skills: { id: string; topics: string[] }[]): string[] {
  return skills.filter((s) => s.topics.some((t) => topics.includes(t))).map((s) => s.id);
}
