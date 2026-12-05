// /me/: an activity calendar and badges, both derived from what this browser has recorded (visits,
// pieces finished, calibration answers, saved cards). Badges are keepsakes; they do not count
// towards XP or levels.

import { escapeHtml as esc } from './store.ts';
import { localFacts } from './progress.ts';
import { savedCards } from './feed/state.ts';
import { calibrationHistory } from '../lib/calibration.ts';
import { collected, recallDays } from '../lib/concepts.ts';
import { attempts } from '../lib/training.ts';
import { RULES, dayOf } from '../lib/progression.ts';

const DAY = 86400000;

/** Longest run of consecutive days. */
function longestStreak(days: string[]): number {
  let best = 0;
  let run = 0;
  let prev: number | null = null;
  for (const d of [...new Set(days)].sort()) {
    const t = Date.parse(d);
    run = prev !== null && t - prev === DAY ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}

/** Weeks as columns, Monday on top, ending with the current week. */
export function renderCalendar(el: HTMLElement, weeks: number) {
  const { days, read } = localFacts();
  const visited = new Set(days);
  const finished = new Map<string, string[]>();
  for (const [key, r] of Object.entries(read)) {
    const d = dayOf(Date.parse(r.at));
    finished.set(d, [...(finished.get(d) ?? []), key]);
  }
  const today = Date.parse(dayOf());
  const weekday = (new Date(today).getUTCDay() + 6) % 7;
  const start = today - (weeks * 7 - 1 - (6 - weekday)) * DAY;
  const cells: string[] = [];
  const months: string[] = [];
  for (let w = 0; w < weeks; w++) {
    const first = new Date(start + w * 7 * DAY);
    months.push(first.getUTCDate() <= 7 ? `<span style="grid-column:${w + 1}">${first.getUTCMonth() + 1}月</span>` : '');
    for (let i = 0; i < 7; i++) {
      const t = start + (w * 7 + i) * DAY;
      if (t > today) {
        cells.push('<i class="ac-future"></i>');
        continue;
      }
      const d = new Date(t).toISOString().slice(0, 10);
      const n = finished.get(d)?.length ?? 0;
      const lv = n >= 3 ? 4 : n === 2 ? 3 : n === 1 ? 2 : visited.has(d) ? 1 : 0;
      const label = `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日 · ${lv === 0 ? '没有来' : n ? `读完 ${n} 篇` : '来过'}`;
      cells.push(`<i class="ac-${lv}${t === today ? ' ac-today' : ''}" title="${label}"></i>`);
    }
  }
  const active = [...visited].filter((d) => Date.parse(d) >= start).length;
  el.innerHTML = `<div class="ac-scroll"><div class="ac-months" style="grid-template-columns:repeat(${weeks}, 1fr)">${months.join('')}</div>
    <div class="ac-grid" style="grid-template-columns:repeat(${weeks}, 1fr)" role="img" aria-label="最近 ${weeks} 周里有 ${active} 天来过">${cells.join('')}</div></div>
    <p class="ac-legend"><span>最近 ${weeks} 周来过 <b>${active}</b> 天 · 最长连续 <b>${longestStreak(days)}</b> 天</span><span aria-hidden="true">少 <i class="ac-0"></i><i class="ac-1"></i><i class="ac-2"></i><i class="ac-3"></i><i class="ac-4"></i> 多</span></p>`;
}

/** A keepsake with levels (adapted from Nobody's honours, docs/FROM_NOBODY.md § 3.3). */
interface Honour {
  id: string;
  /** One title per level; the medal shows the title of the level reached (or of the first). */
  titles: string[];
  /** What each level needs, in `unit`s. */
  levels: number[];
  /** The reader's count now. */
  value: number;
  /** "再读完 7 篇": what the next level still needs (`n` short of the threshold `to`). */
  more: (n: number, to: number) => string;
  /** One line on where to get more. */
  hint: string;
  /** For the rare badge that isn't a simple count: reached or not, and what is missing. */
  custom?: { reached: boolean; missing: string };
}

const EARNED = 'rw:badges';

/** Levels reached are kept, so a badge never goes back down (a later Brier score, say). */
function earned(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(EARNED) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

function honours(): Honour[] {
  const { days, read } = localFacts();
  const n = Object.keys(read).length;
  const cal = calibrationHistory();
  const brier = cal.length ? cal.reduce((s, e) => s + (1 - (e.correct ? e.conf : 100 - e.conf) / 100) ** 2, 0) / cal.length : 1;
  const night = Object.values(read).some((r) => {
    const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: RULES.timezone }).format(Date.parse(r.at)));
    return h < 5;
  });
  return [
    { id: 'first', titles: ['初来乍到'], levels: [1], value: new Set(days).size, more: () => '第一次来访', hint: '你已经来了。' },
    { id: 'streak', titles: ['三日不辍', '一周全勤', '月度常客'], levels: [3, 7, 30], value: longestStreak(days), more: (_, to) => `最长连续来访达到 ${to} 天`, hint: '有空就来看看，哪怕只读一段。' },
    { id: 'read', titles: ['第一篇', '十篇在手', '书架渐满', '坐拥书城'], levels: [1, 10, 50, 150], value: n, more: (k) => `再读完 ${k} 篇`, hint: '在文库点“适合我”，挑一篇难度合适的。' },
    { id: 'cal', titles: ['估一估', '常估常新', '校准老手'], levels: [5, 25, 100], value: cal.length, more: (k) => `再答 ${k} 道校准题`, hint: '实验室和刷卡片里都有校准题。' },
    {
      id: 'calgood',
      titles: ['刻度精准'],
      levels: [1],
      value: 0,
      more: () => '',
      hint: '把握别说得太满，也别太虚：成长页的校准曲线会告诉你偏向哪边。',
      custom: {
        reached: cal.length >= 10 && brier < 0.2,
        missing: cal.length < 10 ? `再答 ${10 - cal.length} 道校准题，平均 Brier 低于 0.2` : `平均 Brier 降到 0.2 以下（现在 ${brier.toFixed(2)}）`,
      },
    },
    { id: 'drill', titles: ['初次实测', '勤练', '百炼'], levels: [1, 10, 30], value: attempts().length, more: (k) => `再完成 ${k} 次训练`, hint: '训练场里每项能力下面都有练习。' },
    { id: 'saves', titles: ['收藏家', '藏书阁'], levels: [5, 20], value: savedCards().length, more: (k) => `再收藏 ${k} 篇或张卡片`, hint: '在刷卡片里点“收藏”，留住想再看的。' },
    { id: 'night', titles: ['夜读者'], levels: [1], value: night ? 1 : 0, more: () => '在凌晨 0–5 点读完一篇', hint: '不过，早点睡也很好。' },
    { id: 'concepts', titles: ['图鉴初成', '博闻'], levels: [10, 50], value: Object.keys(collected()).length, more: (k) => `再收集 ${k} 个概念`, hint: '阅读时点开带虚线的术语，就会收进图鉴。' },
    { id: 'recall', titles: ['温故', '知新', '常温常新'], levels: [1, 7, 30], value: recallDays(), more: (k) => `再玩 ${k} 天每日回忆`, hint: '概念图鉴下面有每日回忆，每天几道题。' },
  ];
}

/** Level reached now: the count against the thresholds, or the custom check. */
function levelNow(h: Honour): number {
  if (h.custom) return h.custom.reached ? 1 : 0;
  return h.levels.filter((x) => h.value >= x).length;
}

export function renderBadges(el: HTMLElement) {
  const kept = earned();
  const list = honours().map((h) => ({ h, level: Math.max(levelNow(h), kept[h.id] ?? 0) }));
  const next: Record<string, number> = { ...kept };
  for (const { h, level } of list) if (level > (kept[h.id] ?? 0)) next[h.id] = level;
  try {
    localStorage.setItem(EARNED, JSON.stringify(next));
  } catch {
    /* storage blocked: badges are recomputed next time */
  }
  const total = list.reduce((s, x) => s + x.h.levels.length, 0);
  const got = list.reduce((s, x) => s + x.level, 0);
  el.innerHTML = `<p class="bd-count">已获得 <b>${got}</b> / ${total} 级 · 徽章只是纪念，不计入经验和等级</p>
    <ul class="bd-list">${list
      .map(({ h, level }) => {
        const max = h.levels.length;
        const title = h.titles[Math.max(0, level - 1)];
        const done = level >= max;
        // Progress towards the next level, from the previous threshold.
        const from = level ? h.levels[level - 1] : 0;
        const to = h.levels[Math.min(level, max - 1)];
        const p = done ? 1 : h.custom ? 0 : Math.max(0, Math.min(1, (h.value - from) / (to - from)));
        const state = done
          ? `✓ ${max > 1 ? '已满级' : '已获得'}`
          : `${level ? `下一级「${h.titles[level]}」：` : ''}${h.custom ? h.custom.missing : h.more(to - h.value, to)}`;
        return `<li class="bd${level ? ' is-got' : ''}" data-badge="${h.id}" data-level="${level}">
          <span class="bd-medal" aria-hidden="true" style="--p:${Math.round(p * 100)}%"><span>${esc(title.slice(0, 1))}</span></span>
          <span class="bd-text"><b>${esc(title)}${max > 1 ? ` <span class="bd-lv">${level} / ${max} 级</span>` : ''}</b><small>${esc(state)}</small>${done ? '' : `<small class="bd-hint">${esc(h.hint)}</small>`}</span>
        </li>`;
      })
      .join('')}</ul>`;
}
