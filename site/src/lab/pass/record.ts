// Turns the reader's progression (src/scripts/progress.ts: the account's when logged in, this
// browser's otherwise) plus the locally stored reading and calibration detail into the pass's
// record. Levels, XP and materials come from the shared rules (api/progression.yaml).

import { LEVELS, RULES, levelProgress, levelRule, nextStep, type LevelRule, type Material } from '../../lib/progression.ts';
import { localSkillPoints, type Status } from '../../scripts/progress.ts';
import { testedScores } from '../../lib/training.ts';
import { SKILLS, skillRank } from '../../lib/progression.ts';
import { load as labLoad, save as labSave, visitorCode } from '../store.ts';
import type { PassContent } from './data.ts';

/** The reader marks a piece finished at 90% of its blocks (see src/scripts/reader/index.ts). */
const FINISHED = 0.9;

export interface NextNeed {
  level: LevelRule;
  xpMissing: number;
  exam?: string;
  needsLogin: boolean;
}

export interface PassRecord {
  code: string;
  issued: string; // YYYY.MM.DD
  level: LevelRule;
  material: Material;
  xp: number;
  /** 0–1 from this level's threshold to the next. */
  progress: number;
  next: NextNeed | null;
  breakdown: Record<string, number>;
  streak: number;
  /** Account name when logged in; null = this browser's record only. */
  name: string | null;
  calib: { count: number; last: { conf: number; correct: boolean } | null; brier: number[] };
  articles: { done: number; total: number };
  works: { title: string; done: number; total: number }[];
  episodes: { done: number; total: number };
  /** Top skills by reading points: rank name and tested score (0–1, or null). */
  skills: { zh: string; rank: string; points: number; tested: number | null }[];
  items: number;
  empty: boolean;
  demo: boolean;
}

type Detail = Pick<PassRecord, 'calib' | 'articles' | 'works' | 'episodes' | 'skills'>;
type Progress = Pick<Status, 'xp' | 'level' | 'streak' | 'breakdown'> & { name: string | null };

function siteLoad<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem('rw:' + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

const brierOf = (conf: number, correct: boolean) => (1 - (correct ? conf : 100 - conf) / 100) ** 2;

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

function finish(code: string, issued: string, demo: boolean, p: Progress, d: Detail): PassRecord {
  const items = d.articles.done + d.episodes.done + d.works.reduce((s, w) => s + w.done, 0);
  const level = levelRule(p.level);
  const step = nextStep(p.xp, p.level);
  return {
    ...d,
    code, issued, demo, items,
    level,
    material: level.material,
    xp: p.xp,
    progress: levelProgress(p.xp, p.level),
    next: step && { level: step.rule, xpMissing: step.xpMissing, exam: step.exam, needsLogin: !!step.exam && !p.name },
    breakdown: p.breakdown,
    streak: p.streak,
    name: p.name,
    empty: p.xp === 0 && items === 0 && d.calib.count === 0,
  };
}

/** The same record shown at another level (the old face during the upgrade ceremony). */
export function atLevel(r: PassRecord, level: number): PassRecord {
  const l = levelRule(level);
  const step = nextStep(r.xp, l.level);
  return {
    ...r,
    level: l,
    material: l.material,
    progress: levelProgress(r.xp, l.level),
    next: step && { level: step.rule, xpMissing: step.xpMissing, exam: step.exam, needsLogin: !!step.exam && !r.name },
  };
}

function emptyDetail(content: PassContent): Detail {
  return {
    calib: { count: 0, last: null, brier: [] },
    articles: { done: 0, total: content.articles.length },
    works: content.works.map((w) => ({ title: w.title, done: 0, total: w.chapters })),
    episodes: { done: 0, total: content.shows.reduce((s, sh) => s + sh.episodes.length, 0) },
    skills: [],
  };
}

/** The reader's three strongest skills (docs/PROGRESSION.md#difficulty-and-skills). */
function topSkills(): Detail['skills'] {
  const points = localSkillPoints();
  const tested = testedScores();
  return SKILLS.map((s) => ({ zh: s.zh, points: points.get(s.id) ?? 0, rank: skillRank(points.get(s.id) ?? 0).zh, tested: tested.get(s.id)?.latest ?? null }))
    .filter((s) => s.points > 0 || s.tested !== null)
    .sort((a, b) => b.points - a.points || (b.tested ?? 0) - (a.tested ?? 0))
    .slice(0, 3);
}

function localDetail(content: PassContent): Detail {
  const progress = siteLoad<Record<string, { block: number; total: number }>>('progress', {});
  const done = (url: string) => {
    const p = progress[url];
    return !!p && p.total > 0 && p.block >= Math.ceil(p.total * FINISHED);
  };
  // /lab/ appends every answer to rw:lab:calibrations.
  let history: { conf: number; correct: boolean }[] = [];
  const list = JSON.parse(labLoad('calibrations') ?? '[]');
  if (Array.isArray(list)) history = list.filter((e) => e && typeof e.conf === 'number').map((e) => ({ conf: e.conf, correct: !!e.correct }));
  const eps = content.shows.flatMap((s) => s.episodes);
  return {
    calib: { count: history.length, last: history.at(-1) ?? null, brier: history.map((h) => brierOf(h.conf, h.correct)) },
    articles: { done: content.articles.filter((a) => done(a.url)).length, total: content.articles.length },
    works: content.works.map((w) => {
      const read = siteLoad<number[]>(`read:${w.slug}`, []).filter((n) => n >= 1 && n <= w.chapters);
      return { title: w.title, done: new Set(read).size, total: w.chapters };
    }),
    episodes: { done: eps.filter((e) => done(e.url)).length, total: eps.length },
    skills: topSkills(),
  };
}

export function readRecord(content: PassContent, st: Status, opts: { fixed: boolean; forceEmpty?: boolean }): PassRecord {
  const code = visitorCode(opts.fixed);
  let issued = opts.fixed ? '2026.06.11' : labLoad('pass-issued');
  if (!issued) labSave('pass-issued', (issued = today()));
  if (opts.forceEmpty) {
    return finish(code, issued, false, { xp: 0, level: 0, streak: 0, breakdown: {}, name: null }, emptyDetail(content));
  }
  return finish(code, issued, false, { ...st, name: st.me?.name ?? null }, localDetail(content));
}

/**
 * ?demo=1 and the forced-level shots only: plausible numbers for screenshots (marked DEMO on the
 * card), bounded by the real content counts and placed 45% of the way into the level.
 */
export function demoRecord(content: PassContent, level = 2): PassRecord {
  const conf = [70, 85, 55, 99, 85, 70, 85];
  const hit = [true, true, false, true, false, true, true];
  const eps = content.shows.reduce((s, sh) => s + sh.episodes.length, 0);
  const l = levelRule(level);
  const n = LEVELS[l.level + 1];
  const xp = l.xp + Math.round(((n ? n.xp : l.xp * 1.5) - l.xp) * 0.45);
  const calibXp = conf.length * RULES.xp.calibration;
  const checkin = Math.min(xp - calibXp, Math.round(xp * 0.2));
  const breakdown: Record<string, number> = xp > 0 ? { checkin: Math.max(0, checkin), read: Math.max(0, xp - calibXp - Math.max(0, checkin)), calibration: Math.min(xp, calibXp) } : {};
  return finish(visitorCode(true), '2026.06.11', true, { xp, level: l.level, streak: 4, breakdown, name: l.level >= 2 ? '示例读者' : null }, {
    calib: { count: conf.length, last: { conf: 85, correct: true }, brier: conf.map((c, i) => brierOf(c, hit[i])) },
    articles: { done: Math.min(2, content.articles.length), total: content.articles.length },
    works: content.works.map((w) => ({ title: w.title, done: Math.min(w.chapters, Math.ceil(w.chapters * 0.67)), total: w.chapters })),
    episodes: { done: Math.min(1, eps), total: eps },
    skills: [
      { zh: '察觉', rank: '熟悉', points: 18, tested: 0.72 },
      { zh: '更新', rank: '熟悉', points: 12, tested: 0.64 },
      { zh: '校准', rank: '入门', points: 6, tested: 0.41 },
    ],
  });
}
