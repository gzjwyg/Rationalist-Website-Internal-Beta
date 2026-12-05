// Daily missions in the browser (lib/missions.ts): three pips on the level chip, a toast the moment
// one is done, a ★ for finishing all three (kept in rw:missions), and the mission card on /me/,
// /train/ and the home page.

import { escapeHtml as esc, load, save, toast } from './store.ts';
import { localFacts } from './progress.ts';
import { attempts } from '../lib/training.ts';
import { missionDone, missionsFor } from '../lib/missions.ts';
import type { Mission } from '../lib/missions.ts';
import { dayOf } from '../lib/progression.ts';

interface Saved {
  day: string;
  /** Missions already announced today. */
  seen: string[];
  /** Days on which all three were done. */
  full: string[];
}

const live = () => (document.body.dataset.skillsLive ?? '').split(' ').filter(Boolean);

export function todaysMissions(): Mission[] {
  const reads = Object.values(localFacts().read);
  return missionsFor(dayOf(), live(), reads, attempts());
}

function saved(): Saved {
  const s = load<Partial<Saved>>('missions', {});
  return { day: s.day ?? '', seen: Array.isArray(s.seen) ? s.seen : [], full: Array.isArray(s.full) ? s.full : [] };
}

/** Stars: days with all three missions done, and the current run of such days. */
export function missionStars(): { total: number; run: number } {
  const full = [...new Set(saved().full)].sort();
  let run = 0;
  let t = Date.parse(dayOf());
  if (!full.includes(dayOf())) t -= 86400000;
  while (full.includes(new Date(t).toISOString().slice(0, 10))) {
    run++;
    t -= 86400000;
  }
  return { total: full.length, run };
}

function paintPips(ms: Mission[]) {
  const pips = document.querySelector<HTMLElement>('[data-pips]');
  if (!pips) return;
  pips.hidden = false;
  pips.querySelectorAll('i').forEach((p, k) => p.classList.toggle('is-done', !!ms[k] && missionDone(ms[k])));
  const chip = pips.closest<HTMLElement>('[data-lv-chip]');
  if (chip) chip.dataset.missionSum = `今日任务 ${ms.filter(missionDone).length}/3`;
}

/** Announces missions finished since the last look. */
function check() {
  const ms = todaysMissions();
  const s = saved();
  const today = dayOf();
  if (s.day !== today) {
    s.day = today;
    s.seen = ms.filter(missionDone).map((m) => m.id);
  }
  const fresh = ms.filter((m) => missionDone(m) && !s.seen.includes(m.id));
  for (const m of fresh) s.seen.push(m.id);
  const allDone = ms.every(missionDone);
  const newlyFull = allDone && !s.full.includes(today);
  if (newlyFull) s.full = [...s.full, today].slice(-400);
  save('missions', s);
  paintPips(ms);
  if (newlyFull) {
    const pips = document.querySelector<HTMLElement>('[data-pips]');
    pips?.classList.remove('is-full');
    void pips?.offsetWidth;
    pips?.classList.add('is-full');
    window.setTimeout(() => toast(`★ 今日任务全部完成 · 累计 ${missionStars().total} 颗星`), 1600);
  } else if (fresh.length) window.setTimeout(() => toast(`✓ 今日任务：${fresh.map((m) => m.zh).join('、')}（${ms.filter(missionDone).length}/3）`), 1600);
  document.dispatchEvent(new CustomEvent('rw:missions'));
}

export function initMissions() {
  check();
  document.addEventListener('rw:credit', check);
  document.addEventListener('rw:drill', check);
}

/** The mission card: today's three, with progress and where to go. */
export function renderMissionCard(el: HTMLElement) {
  const paint = () => {
    const ms = todaysMissions();
    const stars = missionStars();
    el.innerHTML = `<div class="ms-head"><b>今日任务</b><span>${ms.filter(missionDone).length}/3${stars.total ? ` · ★ ${stars.total}${stars.run > 1 ? ` · 连续 ${stars.run} 天` : ''}` : ''}</span></div>
      <ul class="ms-list">${ms
        .map(
          (m) => `<li class="${missionDone(m) ? 'is-done' : ''}"><a href="${esc(m.href)}"><i aria-hidden="true">${missionDone(m) ? '✓' : ''}</i><span>${esc(m.zh)}</span>${m.goal > 1 ? `<small>${m.have}/${m.goal}</small>` : ''}</a></li>`,
        )
        .join('')}</ul>
      <p class="ms-note">三项都完成得一颗 ★。每天北京时间零点换新。</p>`;
  };
  paint();
  document.addEventListener('rw:missions', paint);
}
