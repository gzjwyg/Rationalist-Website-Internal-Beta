// The character sheet on /me/: skills (熟练 vs 实测), calibration and growth, from this browser's
// facts (docs/PROGRESSION.md). Charts: scripts/charts.ts.

import { countedCalibrations, localFacts, localSkillPoints } from './progress.ts';
import { calibrationCurve, growthCurve, radar } from './charts.ts';
import { attempts, calibrationScore, drillXp, probabilityRecord, testedScores } from '../lib/training.ts';
import { LEVELS, RULES, SKILLS, calibrationXp, checkinXp, dayOf, skillRank } from '../lib/progression.ts';
import { collected } from '../lib/concepts.ts';

/** Every XP event this browser knows, in time order. */
export function xpEvents(): { t: number; xp: number; why: string }[] {
  const { days, read } = localFacts();
  const events: { t: number; xp: number; why: string }[] = [];
  let streak = 0;
  let prev: number | null = null;
  for (const d of [...new Set(days)].sort()) {
    const t = Date.parse(d);
    streak = prev !== null && t - prev === 86400000 ? streak + 1 : 1;
    prev = t;
    events.push({ t, xp: checkinXp(streak), why: streak > 1 ? `连续 ${streak} 天访问` : '签到' });
  }
  for (const [key, r] of Object.entries(read)) events.push({ t: Date.parse(r.at), xp: r.xp, why: `读完《${r.t ?? key}》` });
  for (const c of countedCalibrations()) if (c.t) events.push({ t: Date.parse(c.t.length === 7 ? `${c.t}-01` : c.t), xp: calibrationXp(c.conf, !!c.correct), why: '校准题' });
  const runs = attempts();
  drillXp(runs).forEach((xp, i) => xp && events.push({ t: Date.parse(runs[i].at), xp, why: '训练' }));
  return events.filter((e) => Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
}

/** This week against last week (weeks start on Monday, Beijing time), as stat tiles. */
export function paintWeek(el: HTMLElement) {
  const today = Date.parse(dayOf());
  const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * 86400000;
  const week = (t: number) => (t >= monday ? 0 : t >= monday - 7 * 86400000 ? 1 : 2);
  const dayStart = (at: string) => Date.parse(dayOf(Date.parse(at)));
  const { read } = localFacts();
  const reads = Object.values(read);
  const runs = attempts();
  const concepts = Object.values(collected()).map(dayStart);
  const xp = xpEvents();
  const sum = <T,>(list: T[], w: number, at: (x: T) => number, v: (x: T) => number) => list.filter((x) => week(at(x)) === w).reduce((s, x) => s + v(x), 0);
  const tiles: { label: string; now: number; last: number; unit?: string }[] = [
    { label: '读完', now: sum(reads, 0, (r) => dayStart(r.at), () => 1), last: sum(reads, 1, (r) => dayStart(r.at), () => 1), unit: '篇' },
    { label: '专注阅读', now: Math.round(sum(reads, 0, (r) => dayStart(r.at), (r) => r.s) / 60), last: Math.round(sum(reads, 1, (r) => dayStart(r.at), (r) => r.s) / 60), unit: '分钟' },
    { label: '经验', now: sum(xp, 0, (e) => Date.parse(dayOf(e.t)), (e) => e.xp), last: sum(xp, 1, (e) => Date.parse(dayOf(e.t)), (e) => e.xp) },
    { label: '训练', now: sum(runs, 0, (a) => dayStart(a.at), () => 1), last: sum(runs, 1, (a) => dayStart(a.at), () => 1), unit: '次' },
    { label: '新概念', now: concepts.filter((t) => week(t) === 0).length, last: concepts.filter((t) => week(t) === 1).length, unit: '个' },
  ];
  el.replaceChildren(
    ...tiles.map((t) => {
      const tile = document.createElement('div');
      tile.className = 'wk-tile';
      const d = t.now - t.last;
      const label = document.createElement('p');
      label.className = 'wk-label';
      label.textContent = t.label;
      const value = document.createElement('p');
      value.className = 'wk-value';
      value.textContent = String(t.now);
      if (t.unit) {
        const u = document.createElement('small');
        u.textContent = t.unit;
        value.append(u);
      }
      const delta = document.createElement('p');
      delta.className = `wk-delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`;
      delta.textContent = t.last === 0 && t.now === 0 ? '上周也没有' : `${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${Math.abs(d)} · 上周 ${t.last}`;
      tile.append(label, value, delta);
      return tile;
    }),
  );
}

export function paintSheet(root: HTMLElement) {
  const $ = (sel: string) => root.querySelector<HTMLElement>(sel)!;
  const points = localSkillPoints();
  const tested = testedScores();
  const ranks = RULES.skill_ranks.length - 1;

  radar(
    $('[data-radar]'),
    SKILLS.map((s) => {
      const p = points.get(s.id) ?? 0;
      const r = skillRank(p);
      const t = tested.get(s.id);
      return { zh: s.zh, read: Math.min(1, (r.rank + r.progress) / ranks), readLabel: `${r.zh} · ${p} 点`, test: t?.latest ?? null, first: t?.first ?? null };
    }),
  );

  const pairs = probabilityRecord();
  const cal = $('[data-cal]');
  // The line charts follow their container's width.
  const redraw = (el: HTMLElement, draw: () => void) => {
    let w = el.clientWidth;
    new ResizeObserver(() => {
      if (Math.abs(el.clientWidth - w) < 24) return;
      w = el.clientWidth;
      draw();
    }).observe(el);
    draw();
  };
  if (pairs.length < 3) cal.innerHTML = '<p class="ch-empty">至少答 3 道带把握的题，这里会画出你的校准曲线。<br /><a href="/train/">去训练场</a> 或 <a href="/lab/?calibrate=1">实验室</a>。</p>';
  else {
    redraw(cal, () => calibrationCurve(cal, pairs));
    const score = calibrationScore(pairs)!;
    const brier = pairs.reduce((s, [p, y]) => s + (p - (y ? 1 : 0)) ** 2, 0) / pairs.length;
    $('[data-cal-sum]').textContent = `${pairs.length} 次判断 · Brier ${brier.toFixed(2)} · 校准分 ${Math.round(score * 100)}`;
  }

  const growth = $('[data-growth]');
  const valid = xpEvents();
  if (valid.length < 2) growth.innerHTML = '<p class="ch-empty">多读几篇、多练几次，这里会画出你的成长曲线。</p>';
  else redraw(growth, () => growthCurve(growth, valid, LEVELS.map((l) => ({ level: l.level, zh: l.zh, xp: l.xp }))));
}
