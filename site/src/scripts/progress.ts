// Experience and clearance levels in the browser (docs/PROGRESSION.md). XP is derived from stored
// facts, so nothing can be counted twice:
//   rw:xp                 { days: [YYYY-MM-DD…], read: { <piece key>: { xp, at, s, d, k } } }
//                         (s: active seconds, d: difficulty, k: skills trained)
//   rw:lab:calibrations   answers from /lab/ (written by the lab)
// Anonymous readers progress up to level 1 here. After login the backend is authoritative: local
// facts are sent to /progress/sync and its totals are shown instead.

import { SIGN_IN } from '../config.ts';
import { api } from './http.ts';
import { getMe, hasAccount } from './account.ts';
import { escapeHtml, load, loadSession, save, saveSession, toast } from './store.ts';
import type { Me, ProgressEvent, ServerProgress } from '../lib/api.ts';
import {
  LEVELS,
  RULES,
  activeSecondsNeeded,
  calibrationXp,
  checkinTotals,
  checkinXp,
  dayOf,
  levelFor,
  levelProgress,
  levelRule,
  listenXp,
  nextStep,
  readXpParts,
  skillPoints,
} from '../lib/progression.ts';
import type { Difficulty } from '../lib/progression.ts';
import { attempts, drillXp, recordAttempt } from '../lib/training.ts';
import type { Attempt } from '../lib/training.ts';

export interface ReadRecord {
  xp: number;
  at: string;
  s: number;
  /** Title, for /me/ (records made before it was added only have the key). */
  t?: string;
  d?: Difficulty;
  k?: string[];
}

export interface LocalState {
  days: string[];
  read: Record<string, ReadRecord>;
}

/** What a finished piece is worth: the piece facts the reading page knows. */
export interface PieceFacts {
  key: string;
  title: string;
  chars: number;
  d: Difficulty;
  skills: string[];
}

/** A credited piece, for the completion panel: XP by part and skill points gained. */
export interface Credit {
  key: string;
  xp: number;
  parts: { label: string; xp: number }[];
  gains: { id: string; before: number; after: number }[];
}

interface Calibration {
  q?: string;
  conf: number;
  correct: boolean;
  t?: string;
}

export interface Status {
  xp: number;
  level: number;
  streak: number;
  read: number;
  breakdown: Record<string, number>;
  source: 'local' | 'server';
  me: Me | null;
}

const NO_EXAMS: ReadonlySet<string> = new Set();

function state(): LocalState {
  const s = load<Partial<LocalState>>('xp', {});
  return { days: Array.isArray(s.days) ? s.days : [], read: s.read && typeof s.read === 'object' ? s.read : {} };
}

/** The browser's own facts, for the activity calendar and badges on /me/. */
export function localFacts(): LocalState {
  return state();
}

function calibrations(): Calibration[] {
  try {
    const list = JSON.parse(localStorage.getItem('rw:lab:calibrations') ?? '[]');
    return Array.isArray(list) ? list.filter((c) => c && typeof c.conf === 'number') : [];
  } catch {
    return [];
  }
}

/** Calibration answers that count: the first per question and month, as the backend deduplicates
 *  them (the lab repeats questions once all are answered). */
export function countedCalibrations(): (Calibration & { key: string })[] {
  const seen = new Set<string>();
  const out: (Calibration & { key: string })[] = [];
  calibrations().forEach((c, i) => {
    const key = `${c.q ?? `legacy-${i}`}|${(c.t ?? '').slice(0, 7)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...c, key });
  });
  return out;
}

export function localStatus(): Status {
  const s = state();
  const check = checkinTotals(s.days);
  const read = Object.values(s.read).reduce((n, r) => n + r.xp, 0);
  const calib = countedCalibrations().reduce((n, c) => n + calibrationXp(c.conf, !!c.correct), 0);
  const drill = drillXp().reduce((n, x) => n + x, 0);
  const xp = check.xp + read + calib + drill;
  return {
    xp,
    level: levelFor(xp, NO_EXAMS),
    streak: check.streak,
    read: Object.keys(s.read).length,
    breakdown: { checkin: check.xp, read, calibration: calib, drill },
    source: 'local',
    me: null,
  };
}

/** Everything stored locally, as events for /progress/sync. */
export function localEvents(): ProgressEvent[] {
  const s = state();
  return [
    ...s.days.map((date) => ({ type: 'checkin' as const, date })),
    ...Object.entries(s.read).map(([key, r]) => ({ type: 'read' as const, key, at: r.at, active_seconds: r.s, xp: r.xp })),
    ...countedCalibrations().map((c) => ({ type: 'calibration' as const, q: c.key.split('|')[0], conf: c.conf, correct: !!c.correct, at: (c.t ?? '').slice(0, 7) })),
    ...attempts().map((a) => ({ type: 'drill' as const, id: a.id, score: a.score, at: a.at, ...(a.ungraded ? { ungraded: true } : {}) })),
  ];
}

const SERVER_TTL = 2 * 60 * 1000;

async function serverProgress(force = false): Promise<ServerProgress | null> {
  const cached = loadSession<{ at: number; p: ServerProgress } | null>('sp', null);
  if (!force && cached && Date.now() - cached.at < SERVER_TTL) return cached.p;
  try {
    const p = await api<ServerProgress>('/progress');
    saveSession('sp', { at: Date.now(), p });
    return p;
  } catch {
    return cached?.p ?? null;
  }
}

/** The status to show: the account's when logged in, the browser's otherwise. */
export async function status(): Promise<Status> {
  const local = localStatus();
  if (!hasAccount()) return local;
  const me = await getMe();
  if (!me) return local;
  const p = await serverProgress();
  if (!p) return { ...local, me };
  return { xp: p.xp, level: p.level, streak: p.streak, read: p.read.length, breakdown: p.breakdown, source: 'server', me };
}

/** Sends events in batches of at most 2000 (the contract's limit per request). Resolves to whether
 *  every batch was accepted; a failed one is sent again at the next login or calibration sync. */
async function sync(events: ProgressEvent[]): Promise<boolean> {
  if (!hasAccount() || !events.length) return false;
  try {
    for (let i = 0; i < events.length; i += 2000) {
      const p = await api<ServerProgress>('/progress/sync', { body: { events: events.slice(i, i + 2000) } });
      saveSession('sp', { at: Date.now(), p });
    }
    return true;
  } catch {
    return false;
  }
}

// ---- earning ------------------------------------------------------------------------------------

async function after(earned: number, why: string, event: ProgressEvent) {
  await sync([event]);
  const now = await status();
  toast(`+${earned} 经验 · ${why}`);
  renderChip(now);
  // A finished piece has its own moment on the page first (scripts/settle.ts); the level-up waits.
  if (event.type === 'read' || event.type === 'drill') window.setTimeout(() => celebrate(now.level), 2800);
  else celebrate(now.level);
}

function checkin() {
  const today = dayOf();
  const s = state();
  if (s.days.includes(today)) return;
  s.days.push(today);
  s.days.sort();
  save('xp', s);
  const { streak } = checkinTotals(s.days);
  void after(checkinXp(streak), streak > 1 ? `连续 ${streak} 天访问` : '今日签到', { type: 'checkin', date: today });
}

/** A finished drill: stored, synced, and worth this much XP. */
export function creditDrill(a: Attempt, title: string): number {
  recordAttempt(a);
  const all = drillXp();
  const xp = all[all.length - 1] ?? 0;
  document.dispatchEvent(new CustomEvent('rw:drill'));
  const event: ProgressEvent = { type: 'drill', id: a.id, score: a.score, at: a.at, ...(a.ungraded ? { ungraded: true } : {}) };
  if (xp > 0) void after(xp, `完成训练《${title}》`, event);
  else void sync([event]);
  return xp;
}

/** Skill points from the pieces this browser has finished (records made before skills existed
 *  carry no difficulty and count nothing). */
export function localSkillPoints(read: LocalState['read'] = state().read): Map<string, number> {
  const pts = new Map<string, number>();
  for (const r of Object.values(read)) if (r.d && r.k) for (const id of r.k) pts.set(id, (pts.get(id) ?? 0) + skillPoints(r.d));
  return pts;
}

/** Whether a piece already counted in this browser. */
export const hasRead = (key: string) => !!state().read[key];

function credit(p: PieceFacts, xp: number, parts: Credit['parts'], seconds: number, why: string): Credit {
  const s = state();
  const before = localSkillPoints(s.read);
  const at = new Date().toISOString();
  s.read[p.key] = { xp, at, s: Math.floor(seconds), t: p.title, d: p.d, k: p.skills };
  save('xp', s);
  const gains = p.skills.map((id) => ({ id, before: before.get(id) ?? 0, after: (before.get(id) ?? 0) + skillPoints(p.d) }));
  const c: Credit = { key: p.key, xp, parts, gains };
  document.dispatchEvent(new CustomEvent<Credit>('rw:credit', { detail: c }));
  void after(xp, `${why}《${p.title}》`, { type: 'read', key: p.key, at, active_seconds: Math.floor(seconds), xp });
  return c;
}

/** A piece was finished (≥ 90% of blocks). Counts once, given enough active reading time. */
export function creditRead(p: PieceFacts, activeSeconds: number): Credit | 'too-fast' | 'already' {
  if (hasRead(p.key)) return 'already';
  if (activeSeconds < activeSecondsNeeded(p.chars)) return 'too-fast';
  const x = readXpParts(p.chars, p.d);
  const parts = [
    { label: '读完', xp: x.base },
    { label: '篇幅', xp: x.length },
    { label: `难度 ${'★'.repeat(p.d)}`, xp: x.difficulty },
  ].filter((part) => part.xp > 0);
  return credit(p, x.base + x.length + x.difficulty, parts, activeSeconds, '读完');
}

/** Podcast episodes: minutes actually played, plus the difficulty bonus. */
export function creditListen(p: PieceFacts, minutes: number): Credit | null {
  if (hasRead(p.key)) return null;
  const listened = listenXp(minutes);
  if (listened < 1) return null;
  const bonus = readXpParts(p.chars, p.d).difficulty;
  const parts = [
    { label: `收听 ${Math.round(minutes)} 分钟`, xp: listened },
    { label: `难度 ${'★'.repeat(p.d)}`, xp: bonus },
  ].filter((part) => part.xp > 0);
  return credit(p, listened + bonus, parts, minutes * 60, '听完');
}

// ---- the header chip and the level-up moment --------------------------------------------------

function renderChip(st: Status) {
  const chip = document.querySelector<HTMLAnchorElement>('[data-lv-chip]');
  if (!chip) return;
  const rule = levelRule(st.level);
  const next = nextStep(st.xp, st.level);
  chip.hidden = false;
  chip.dataset.material = rule.material;
  chip.querySelector('b')!.textContent = `L${st.level}`;
  chip.querySelector<HTMLElement>('i')!.style.width = `${Math.round(levelProgress(st.xp, st.level) * 100)}%`;
  chip.title = `${rule.zh} · ${st.xp} 经验` + (next ? (next.xpMissing > 0 ? ` · 距 L${next.rule.level} 还差 ${next.xpMissing} 经验` : SIGN_IN && next.exam ? ` · 经验已够 L${next.rule.level}，还需通过考核` : '') : '') + (st.streak > 1 ? ` · 连续 ${st.streak} 天` : '') + (chip.dataset.missionSum ? ` · ${chip.dataset.missionSum}` : '');
  chip.setAttribute('aria-label', `我的等级：L${st.level} ${rule.zh}，${st.xp} 经验`);
}

/** Shows the level-up moment once per level reached. The first visit only records the level. */
function celebrate(level: number) {
  const seen = load<number | null>('xp:level-seen', null);
  if (seen !== null && level <= seen) return;
  save('xp:level-seen', level);
  if (seen !== null) showLevelUp(seen, level);
}

export function showLevelUp(from: number, to: number) {
  const rule = levelRule(to);
  const unlocks = rule.unlocks.map((u) => RULES.unlocks[u]).filter(Boolean);
  const dlg = document.createElement('dialog');
  dlg.className = 'levelup-dlg';
  dlg.innerHTML = `
    <div class="dlg-body">
      <div class="lu-card mat-${rule.material}" aria-hidden="true"><span class="lu-l">L${to}</span><span class="lu-m">${escapeHtml(RULES.materials[rule.material].zh)}</span></div>
      <p class="lu-kicker">权限提升 · L${from} → L${to}</p>
      <h2>${escapeHtml(rule.zh)} <small>${escapeHtml(rule.en)}</small></h2>
      <p class="lu-mat">通行证升级为「${escapeHtml(RULES.materials[rule.material].zh)}」材质。</p>
      ${unlocks.length ? `<ul>${unlocks.map((u) => `<li>${escapeHtml(u.zh)}${u.planned ? '<small>即将开放</small>' : ''}</li>`).join('')}</ul>` : ''}
      <div class="actions"><a class="btn" href="/me/">查看我的通行证</a><button class="btn primary" type="button" data-close>继续阅读</button></div>
    </div>`;
  document.body.append(dlg);
  dlg.querySelector('[data-close]')!.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
}

/** Calibration answers are made on /lab/, which has no account code: send new ones from here. */
async function syncCalibrations() {
  if (!hasAccount()) return;
  const sent = new Set(load<string[]>('xp:synced-cal-keys', []));
  const fresh = countedCalibrations().filter((c) => !sent.has(c.key));
  if (!fresh.length) return;
  const ok = await sync(fresh.map((c) => ({ type: 'calibration' as const, q: c.key.split('|')[0], conf: c.conf, correct: !!c.correct, at: (c.t ?? '').slice(0, 7) })));
  if (ok) save('xp:synced-cal-keys', [...sent, ...fresh.map((c) => c.key)].slice(-1000));
}

/** Re-reads the facts (after a calibration answered outside /lab/, e.g. in the feed) and updates
 *  the header chip; syncs new calibrations when logged in. */
export function refreshProgress() {
  void syncCalibrations()
    .then(status)
    .then((st) => {
      renderChip(st);
      celebrate(st.level);
    });
}

/** Runs on every page (Base layout). */
export function initProgress() {
  checkin();
  refreshProgress();
  if (SIGN_IN) document.addEventListener('rw:account', async (e) => {
    saveSession('sp', null);
    if ((e as CustomEvent<Me | null>).detail) {
      if (await sync(localEvents())) save('xp:synced-cal-keys', countedCalibrations().map((c) => c.key).slice(-1000));
    }
    const st = await status();
    renderChip(st);
    celebrate(st.level);
  });
  // Calibration answers are written by /lab/; pick them up when the reader comes back.
  window.addEventListener('storage', (e) => {
    if (e.key === 'rw:lab:calibrations' || e.key === 'rw:xp') void status().then(renderChip);
  });
}

export { LEVELS };
