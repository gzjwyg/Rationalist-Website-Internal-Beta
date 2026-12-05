// /train/skill/<id>/: the meters, a sparkline of tested scores, the difficulty ladder with what
// you have read and where you are, and your rank on the rank ladder.

import { getProgress } from './store.ts';
import { hasRead, localSkillPoints } from './progress.ts';
import { paintBests, paintMeters } from './train.ts';
import { attempts, examResults, testedScores } from '../lib/training.ts';
import { challenge } from '../lib/progression.ts';
import type { Difficulty } from '../lib/progression.ts';

const NS = 'http://www.w3.org/2000/svg';

export function initSkillPage(root: HTMLElement) {
  const id = root.dataset.skillPage!;
  const { rank } = paintMeters(root, id, localSkillPoints(), testedScores());
  paintBests(root);

  // Read marks on the ladder.
  for (const a of root.querySelectorAll<HTMLAnchorElement>('.rung-list a[data-key]')) {
    const done = hasRead(a.dataset.key!);
    const started = !done && (getProgress(a.dataset.url!)?.block ?? 0) > 0;
    a.classList.toggle('is-read', done);
    a.classList.toggle('is-started', started);
    if (done) a.title = '已读完';
  }
  // "You are here": the highest tier that is still right for you; the one above is the stretch.
  const rungs = [...root.querySelectorAll<HTMLElement>('[data-tier]')];
  // (At the top rank every tier is easy: then the highest tier that is not too hard.)
  const tiers = rungs.map((r) => Number(r.dataset.tier));
  const fits = tiers.filter((d) => challenge(d as Difficulty, rank) === 'fit');
  const ok = tiers.filter((d) => challenge(d as Difficulty, rank) !== 'hard');
  const here = fits.length ? Math.max(...fits) : ok.length ? Math.max(...ok) : 1;
  for (const r of rungs) {
    const d = Number(r.dataset.tier);
    const c = challenge(d as Difficulty, rank);
    r.classList.add(`is-${c}`);
    if (d === here) {
      r.classList.add('is-here');
      r.querySelector<HTMLElement>('[data-here]')!.hidden = false;
    }
    const list = [...r.querySelectorAll<HTMLAnchorElement>('a[data-key]')];
    const read = list.filter((a) => a.classList.contains('is-read')).length;
    if (list.length) r.querySelector<HTMLElement>('[data-rung-count]')!.textContent += ` · 已读 ${read}`;
  }
  root.querySelectorAll<HTMLElement>('[data-rank]').forEach((li) => li.classList.toggle('is-now', Number(li.dataset.rank) === rank));

  // Sparkline of tested scores over time (drills and exams for this skill).
  const runs = [...attempts(), ...examResults()].filter((a) => a.skills.includes(id)).sort((a, b) => a.at.localeCompare(b.at));
  const spark = root.querySelector<HTMLElement>('[data-spark]')!;
  if (runs.length >= 2) {
    const W = 180;
    const H = 40;
    const x = (i: number) => 4 + (i / (runs.length - 1)) * (W - 8);
    const y = (v: number) => H - 4 - v * (H - 8);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(NS, 'polyline');
    line.setAttribute('points', runs.map((r, i) => `${x(i)},${y(r.score)}`).join(' '));
    line.setAttribute('class', 'sk-spark-line');
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('cx', String(x(runs.length - 1)));
    dot.setAttribute('cy', String(y(runs[runs.length - 1].score)));
    dot.setAttribute('r', '3.5');
    dot.setAttribute('class', 'sk-spark-dot');
    svg.append(line, dot);
    const label = document.createElement('span');
    label.textContent = `${runs.length} 次实测：${runs.map((r) => Math.round(r.score * 100)).join(' → ')}`;
    spark.append(svg, label);
    spark.hidden = false;
  }
}
