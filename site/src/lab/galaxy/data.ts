// Build-time only: turns the site's content into the compact galaxy embedded in /lab/galaxy/.
// Every system is placed here, deterministically (seeded by its key), so the browser ships no
// layout code and the WebGL map and the 2D fallback agree.

import { ASK } from '../../config.ts';
import { STATUS_LABEL } from '../../lib/ui.ts';
import type { Piece, SiteData } from '../../lib/content/types.ts';
import { ARM_FICTION, ARM_FRONTIER, ARM_LIBRARY, ARM_PODCASTS, armPoint, gauss, hash, rng } from './layout.ts';
import { F_RESOURCE, F_UNSURVEYED } from './types.ts';
import type { Faction, GalaxyData, GSystem, Lane } from './types.ts';

const HOME: Faction[] = [
  { key: 'library', name: '文库', en: 'LIBRARY', color: '#52b6ff', url: '/library/', foreign: false },
  { key: 'fiction', name: '小说', en: 'FICTION', color: '#ffb24a', url: '/fiction/', foreign: false },
  { key: 'podcasts', name: '播客', en: 'PODCASTS', color: '#c48bff', url: '/podcasts/', foreign: false },
];
// Foreign civilisations, in order of first appearance in the directory (at most five).
const FOREIGN_COLORS = ['#4fe0a2', '#ff6f72', '#ff9bd6', '#d3f26a', '#e6e9ef'];

const DAY = 86400000;
const round = (v: number) => Math.round(v * 10000) / 10000;

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

function minutes(d?: string): number | null {
  if (!d) return null;
  const parts = d.split(':').map(Number);
  if (parts.some((p) => !Number.isFinite(p))) return null;
  const s = parts.reduce((a, p) => a * 60 + p, 0);
  return parts.length === 1 ? s : s / 60;
}

function oneLine(s?: string): string | undefined {
  if (!s) return undefined;
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 90 ? t.slice(0, 88) + '…' : t;
}

export function buildGalaxyData(site: SiteData): GalaxyData {
  const systems: GSystem[] = [];
  const lanes: Lane[] = [];
  const byKey = new Map<string, number>();
  const dates: string[] = [];
  const add = (s: Omit<GSystem, 'd'> & { date?: string }) => {
    const { date, ...rest } = s;
    if (date) dates.push(date);
    byKey.set(s.k, systems.length);
    systems.push({ ...rest, d: 0, dt: date, x: round(s.x), y: round(s.y) });
    return systems.length - 1;
  };
  const pieceDate = (p: Piece) => p.meta.published ?? p.meta.updated;
  const dateOrder = (a: Piece, b: Piece) => (pieceDate(a) ?? '9').localeCompare(pieceDate(b) ?? '9') || a.key.localeCompare(b.key);
  const piece = (p: Piece, f: number, x: number, y: number, g: string, i: number, extra: Partial<GSystem> = {}) =>
    add({
      k: p.key,
      t: p.meta.title,
      e: p.meta.title_en || undefined,
      f,
      x,
      y,
      u: p.url,
      s: STATUS_LABEL[p.meta.status],
      l: oneLine(p.meta.summary),
      g,
      i,
      date: pieceDate(p),
      ...extra,
    });

  // 文库: articles along arm 0, oldest nearest the core, so the territory grows outward.
  const arts = [...site.articles].sort(dateOrder);
  const artStep = Math.min(0.075, 0.72 / Math.max(1, arts.length));
  arts.forEach((p, i) => {
    const r = rng(hash(p.key));
    const [x, y] = armPoint(ARM_LIBRARY, 0.2 + i * artStep, gauss(r) * 0.025);
    piece(p, 0, x, y, '文库', 3);
  });

  // 小说: works with a known full length (HPMOR) lie along the outer frontier arm, one system per
  // chapter; untranslated ones are unsurveyed. Other works follow each other along arm 1.
  let frontier = '';
  const longWorks = new Set<string>();
  for (const a of ASK.works) {
    const w = site.works.find((x) => x.slug === a.key || x.meta.spoiler_key === a.key);
    if (frontier) continue; // one frontier arm
    frontier = w?.meta.title ?? a.title;
    if (w) longWorks.add(w.slug);
    const total = Math.max(a.chapters, ...(w?.chapters.map((c) => c.meta.number ?? 0) ?? [0]));
    let prev = -1;
    for (let n = 1; n <= total; n++) {
      const c = w?.chapters.find((x) => x.meta.number === n);
      const r = rng(hash(`${a.key}/${n}`));
      const [x, y] = armPoint(ARM_FRONTIER, 0.4 + (0.6 * (n - 1)) / Math.max(1, total - 1), gauss(r) * 0.022);
      const id = c
        ? piece(c, 1, x, y, frontier, 2, { n, l: oneLine(c.meta.summary ?? w!.meta.description) })
        : add({ k: `fiction/${a.key}/${String(n).padStart(3, '0')}`, t: `第 ${n} 章 · 未勘测`, f: F_UNSURVEYED, x, y, g: frontier, i: 1, n, s: '未勘测' });
      if (prev >= 0) lanes.push([prev, id, 0]);
      prev = id;
    }
  }
  let fr = 0.22;
  const works = site.works.filter((w) => !longWorks.has(w.slug));
  const chCount = works.reduce((s, w) => s + w.chapters.length, 0);
  const chStep = Math.min(0.055, 0.7 / Math.max(1, chCount + works.length));
  for (const w of works) {
    const chs = [...w.chapters].sort((a, b) => (a.meta.number ?? 0) - (b.meta.number ?? 0));
    let prev = -1;
    for (const c of chs) {
      const r = rng(hash(c.key));
      const [x, y] = armPoint(ARM_FICTION, fr, gauss(r) * 0.022);
      fr += chStep;
      const id = piece(c, 1, x, y, w.meta.title, 2, { n: c.meta.number, l: oneLine(c.meta.summary ?? w.meta.description) });
      if (prev >= 0) lanes.push([prev, id, 0]);
      prev = id;
    }
    fr += chStep;
  }

  // 播客: shows along arm 2, episodes in order.
  let pr = 0.24;
  let allTimed = true;
  const epCount = site.shows.reduce((s, sh) => s + sh.episodes.length, 0);
  const epStep = Math.min(0.06, 0.7 / Math.max(1, epCount + site.shows.length));
  for (const sh of site.shows) {
    let prev = -1;
    sh.episodes.forEach((ep, n) => {
      const r = rng(hash(ep.key));
      const [x, y] = armPoint(ARM_PODCASTS, pr, gauss(r) * 0.022);
      pr += epStep;
      const m = minutes(ep.meta.duration);
      if (m === null) allTimed = false;
      const id = piece(ep, 2, x, y, sh.meta.title, 2, { n: n + 1, m: m ?? undefined, l: oneLine(ep.meta.summary ?? sh.meta.description) });
      if (prev >= 0) lanes.push([prev, id, 0]);
      prev = id;
    });
    pr += epStep;
  }

  // Foreign civilisations on the rim, one sector per platform.
  const factions = [...HOME];
  const platforms = [...new Set(site.directory.map((d) => d.platform))].slice(0, FOREIGN_COLORS.length);
  platforms.forEach((pl, pi) => {
    const entries = site.directory.filter((d) => d.platform === pl);
    const f = factions.length;
    factions.push({ key: `p-${pi}`, name: pl, en: pl.toUpperCase(), color: FOREIGN_COLORS[pi], url: entries[0].url, foreign: true });
    const base = 0.9 + (pi * Math.PI * 2) / platforms.length;
    entries.forEach((d, j) => {
      const r = rng(hash(d.id));
      const a = base + (j - (entries.length - 1) / 2) * 0.07 + gauss(r) * 0.012;
      const rad = 1.15 + gauss(r) * 0.025;
      add({
        k: `directory/${d.id}`,
        t: d.title,
        e: d.title_en,
        f,
        x: Math.cos(a) * rad,
        y: Math.sin(a) * rad,
        u: d.url,
        ext: 1,
        s: pl,
        l: oneLine([d.translator && `译者：${d.translator}`, d.coverage, d.note].filter(Boolean).join(' · ')),
        g: pl,
        i: 3,
        date: d.added,
      });
    });
  });

  // Reading guides: consecutive items that are systems on the map.
  const refToSystem = (ref: string, key?: string): number | undefined => {
    if (key && byKey.has(key)) return byKey.get(key);
    if (byKey.has(ref)) return byKey.get(ref);
    // A whole work or show: its first system.
    const first = systems.findIndex((s) => s.k.startsWith(ref + '/') && s.f >= 0);
    return first >= 0 ? first : undefined;
  };
  for (const g of site.guides) {
    let prev: number | undefined;
    for (const it of g.items) {
      const id = refToSystem(it.ref, it.pieceKey);
      if (id === undefined) continue;
      if (prev !== undefined && prev !== id) lanes.push([prev, id, 1]);
      prev = id;
    }
  }

  // Glossary terms: faint unowned resources, gathered near the pieces that use them.
  const users = new Map<string, number[]>();
  systems.forEach((s, i) => {
    const p = s.f >= 0 && s.f < HOME.length ? site.pieces.get(s.k) : undefined;
    for (const t of p?.terms ?? []) users.set(t, [...(users.get(t) ?? []), i]);
  });
  for (const t of site.glossary) {
    const r = rng(hash('term:' + t.id));
    const u = users.get(t.id) ?? [];
    let x: number, y: number;
    if (u.length) {
      x = u.reduce((s, i) => s + systems[i].x, 0) / u.length;
      y = u.reduce((s, i) => s + systems[i].y, 0) / u.length;
      const a = r() * Math.PI * 2;
      const d = 0.035 + r() * 0.07;
      x += Math.cos(a) * d;
      y += Math.sin(a) * d;
    } else {
      const k = Math.floor(r() * 4);
      [x, y] = armPoint(k, 0.18 + Math.pow(r(), 0.8) * 0.8, gauss(r) * 0.06);
    }
    const id = add({
      k: `glossary/${t.id}`,
      t: t.zh,
      e: t.en,
      f: F_RESOURCE,
      x,
      y,
      u: `/glossary/#${encodeURIComponent(t.id)}`,
      s: t.kind === 'name' ? '人名' : t.kind === 'title' ? '称谓' : '术语',
      l: oneLine(t.note),
      g: '术语',
      i: 0,
    });
    for (const i of u.slice(0, 6)) lanes.push([i, id, 2]);
  }

  // Dates → days since the first publication. Undated systems exist from the start.
  const now = today();
  const sorted = [...dates].sort();
  const start = sorted[0] ?? now;
  const end = [now, sorted[sorted.length - 1] ?? now].sort()[1];
  const day = (d?: string) => (d ? Math.max(0, Math.round((Date.parse(d) - Date.parse(start)) / DAY)) : 0);
  for (const s of systems) s.d = day(s.dt);

  return {
    start,
    today: end,
    span: Math.max(1, day(end)),
    factions,
    systems,
    lanes,
    podMinutes: allTimed && epCount > 0,
    terms: site.glossary.length,
    frontier,
  };
}
