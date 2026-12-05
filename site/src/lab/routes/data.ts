// Build-time only: turns the reading guides into a transit network (lines, shared stations) for
// /lab/routes/. Layout happens in the browser (layout.ts) so the phone view can rotate it.

import type { SiteData } from '../../lib/content/types.ts';

/** How the browser decides a station is finished (same rules as src/lab/pass/record.ts). */
export type Prog =
  | { t: 'url'; url: string }
  | { t: 'chapter'; work: string; n: number; url: string }
  | { t: 'work'; work: string; chapters: number[] }
  | { t: 'show'; urls: string[] }
  | null;

export interface RStation {
  /** The guide item's ref: the same ref in several guides is one interchange station. */
  id: string;
  title: string;
  url: string;
  external: boolean;
  /** 换乘站外线路: external links and directory entries. */
  outside: boolean;
  kind: string;
  prog: Prog;
}

export interface RStop {
  id: string;
  note: string;
}

export interface RLine {
  slug: string;
  url: string;
  title: string;
  motivation: string;
  summary: string;
  order: number;
  color: string;
  stops: RStop[];
}

export interface RoutesData {
  lines: RLine[];
  stations: RStation[];
}

/** Original line colours, assigned by line order. */
export const PALETTE = ['#36e2ff', '#ff5c9d', '#ffc23d', '#7cf29a', '#a98bff', '#ff8a3d', '#4f8dff', '#e9f1ff'];

export function buildRoutesData(site: SiteData): RoutesData {
  const guides = [...site.guides].sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
  const stations = new Map<string, RStation>();
  const lines: RLine[] = guides.map((g, i) => {
    for (const it of g.items) {
      if (stations.has(it.ref)) continue;
      const parts = it.ref.split('/');
      let prog: Prog = null;
      if (!it.external) {
        if (parts[0] === 'fiction' && parts.length === 3) {
          const p = site.pieces.get(it.ref);
          prog = p?.meta.number ? { t: 'chapter', work: parts[1], n: p.meta.number, url: p.url } : { t: 'url', url: it.url };
        } else if (parts[0] === 'fiction') {
          const w = site.works.find((x) => x.slug === parts[1]);
          if (w) prog = { t: 'work', work: w.slug, chapters: w.chapters.map((c) => c.meta.number ?? 0).filter((n) => n > 0) };
        } else if (parts[0] === 'podcasts' && parts.length === 2) {
          const s = site.shows.find((x) => x.slug === parts[1]);
          if (s) prog = { t: 'show', urls: s.episodes.map((e) => e.url) };
        } else {
          prog = { t: 'url', url: it.url };
        }
      }
      stations.set(it.ref, {
        id: it.ref,
        title: it.title,
        url: it.url,
        external: it.external,
        outside: it.external || parts[0] === 'directory',
        kind: it.kindLabel,
        prog,
      });
    }
    return {
      slug: g.slug,
      url: g.url,
      title: g.title,
      motivation: g.motivation,
      summary: g.summary ?? '',
      order: g.order,
      color: PALETTE[i % PALETTE.length],
      // A guide that lists the same ref twice would loop; keep the first visit only.
      stops: g.items.filter((it, k, all) => all.findIndex((x) => x.ref === it.ref) === k).map((it) => ({ id: it.ref, note: it.note ?? '' })),
    };
  });
  return { lines: lines.filter((l) => l.stops.length), stations: [...stations.values()] };
}
