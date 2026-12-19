// 关系图, after Obsidian's graph view: the site's pages as dots and the links between them as lines,
// laid out when the site is built (no layout runs in the reader's browser). Chapters are drawn as
// their work and episodes as their show, so one long novel is one dot, not a hundred. Concepts from
// the glossary join the pages that use them.

import type { SiteData } from './content/types.ts';

export type NodeKind = 'article' | 'work' | 'show' | 'guide' | 'term';
export type EdgeKind = 'link' | 'guide' | 'term';

export interface GraphNode {
  /** library/slug, fiction/work, podcasts/show, guides/slug, glossary/id. */
  id: string;
  kind: NodeKind;
  label: string;
  url: string;
  x: number;
  y: number;
  r: number;
  degree: number;
  /** The label as drawn (long titles cut short) and where: below the dot, or above, right or left of it when that would cover another label. */
  short: string;
  lx: number;
  ly: number;
  anchor: 'middle' | 'start' | 'end';
}

export interface GraphEdge {
  a: string;
  b: string;
  kind: EdgeKind;
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
}

/** The nodes and lines, before layout. */
export function graphData(data: Pick<SiteData, 'articles' | 'works' | 'shows' | 'guides' | 'glossaryById' | 'backlinks' | 'pieces'>) {
  const nodes = new Map<string, Omit<GraphNode, 'x' | 'y' | 'r' | 'degree' | 'short' | 'lx' | 'ly' | 'anchor'>>();
  const nodeOf = new Map<string, string>(); // page URL → node id
  for (const a of data.articles) {
    nodes.set(a.key, { id: a.key, kind: 'article', label: a.meta.title, url: a.url });
    nodeOf.set(a.url, a.key);
  }
  for (const [list, kind] of [
    [data.works.map((w) => ({ id: `fiction/${w.slug}`, url: w.url, title: w.meta.title, items: w.chapters })), 'work'],
    [data.shows.map((s) => ({ id: `podcasts/${s.slug}`, url: s.url, title: s.meta.title, items: s.episodes })), 'show'],
  ] as const) {
    for (const g of list) {
      nodes.set(g.id, { id: g.id, kind, label: g.title, url: g.url });
      nodeOf.set(g.url, g.id);
      for (const it of g.items) nodeOf.set(it.url, g.id);
    }
  }
  for (const g of data.guides) nodes.set(`guides/${g.slug}`, { id: `guides/${g.slug}`, kind: 'guide', label: g.title, url: g.url });

  const edges = new Map<string, GraphEdge>();
  const link = (a: string | undefined, b: string | undefined, kind: EdgeKind) => {
    if (!a || !b || a === b || !nodes.has(a) || !nodes.has(b)) return;
    const key = [a, b].sort().join('|');
    // A page both linked in the text and listed in a guide is drawn once, as the stronger link.
    if (!edges.has(key) || (edges.get(key)!.kind !== 'link' && kind === 'link')) edges.set(key, { a, b, kind });
  };
  for (const [url, list] of data.backlinks)
    for (const b of list) link(b.from.kind === 'guide' ? `guides/${b.from.url.split('/').filter(Boolean).pop()}` : nodeOf.get(b.from.url), nodeOf.get(url), b.from.kind === 'guide' ? 'guide' : 'link');
  // Concepts (not names or titles) that a page marks.
  for (const p of data.pieces.values())
    for (const id of p.terms) {
      const t = data.glossaryById.get(id);
      if (!t || t.kind !== 'term') continue;
      const tid = `glossary/${id}`;
      if (!nodes.has(tid)) nodes.set(tid, { id: tid, kind: 'term', label: t.zh, url: `/glossary/#${id}` });
      link(nodeOf.get(p.url), tid, 'term');
    }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** Above this many concepts the page hides them until the reader asks (graph.astro). */
export const TERMS_SHOWN = 30;

type Spring = [i: number, j: number, strength: number];
type Box = [left: number, top: number, right: number, bottom: number];

/**
 * Fruchterman–Reingold, deterministic (the same site gives the same picture): springs pull, dots
 * push apart, `gravity` pulls toward (0, 0). Dots that do not move still push the others; `box`
 * keeps the moving ones inside it.
 */
function relax(x: number[], y: number[], springs: Spring[], moves: boolean[], k: number, gravity: number, iterations: number, box?: Box) {
  const n = x.length;
  for (let it = 0; it < iterations; it++) {
    const temp = k * (1 - it / iterations) + 0.5;
    const dx = new Array(n).fill(0);
    const dy = new Array(n).fill(0);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        if (!moves[i] && !moves[j]) continue;
        let ex = x[i] - x[j];
        let ey = y[i] - y[j];
        let d = Math.hypot(ex, ey);
        if (d < 0.01) {
          ex = 0.01 * (i - j);
          ey = 0.01;
          d = Math.hypot(ex, ey);
        }
        const f = (k * k) / d;
        dx[i] += (ex / d) * f;
        dy[i] += (ey / d) * f;
        dx[j] -= (ex / d) * f;
        dy[j] -= (ey / d) * f;
      }
    for (const [i, j, w] of springs) {
      const ex = x[i] - x[j];
      const ey = y[i] - y[j];
      const d = Math.max(0.01, Math.hypot(ex, ey));
      const f = ((d * d) / k) * w;
      dx[i] -= (ex / d) * f;
      dy[i] -= (ey / d) * f;
      dx[j] += (ex / d) * f;
      dy[j] += (ey / d) * f;
    }
    for (let i = 0; i < n; i++) {
      if (!moves[i]) continue;
      dx[i] -= x[i] * gravity;
      dy[i] -= y[i] * gravity;
      const d = Math.hypot(dx[i], dy[i]);
      if (d > 0) {
        x[i] += (dx[i] / d) * Math.min(d, temp);
        y[i] += (dy[i] / d) * Math.min(d, temp);
      }
      if (box) {
        x[i] = Math.min(box[2], Math.max(box[0], x[i]));
        y[i] = Math.min(box[3], Math.max(box[1], y[i]));
      }
    }
  }
}

/**
 * Lays the graph out in two steps, so that the pages stay readable when the glossary is large (the
 * running site has well over a hundred concepts against a few dozen pages):
 *
 * 1. Pages alone. Links and guides are springs, and pages that share concepts pull a little, so
 *    novels on the same ideas sit together. A strong pull to the middle keeps groups that share no
 *    line next to the rest instead of drifting to a far corner. The pages then fill the picture,
 *    leaving a band around the edge for concepts.
 * 2. Concepts, around the pages that use them, while the pages stay where they are.
 *
 * With the concepts hidden (graph.astro does that above TERMS_SHOWN) the pages are therefore as
 * clear as on a small site. The picture grows taller with the number of dots.
 */
export function layout(input: ReturnType<typeof graphData>, width = 1000, height?: number, iterations = 400): Graph {
  const all = input.nodes;
  const h = height ?? 640 + Math.min(260, Math.max(0, all.length - 60) * 3);
  const index = new Map(all.map((v, i) => [v.id, i]));
  const degree = new Array(all.length).fill(0);
  for (const e of input.edges) {
    degree[index.get(e.a)!]++;
    degree[index.get(e.b)!]++;
  }
  const isTerm = all.map((v) => v.kind === 'term');
  const pages = all.map((_, i) => i).filter((i) => !isTerm[i]);
  const terms = all.map((_, i) => i).filter((i) => isTerm[i]);
  const x = new Array(all.length).fill(0);
  const y = new Array(all.length).fill(0);

  // 1. Pages, starting on a circle in id order (stable from build to build).
  const local = new Map(pages.map((g, l) => [g, l]));
  const px = new Array(pages.length).fill(0);
  const py = new Array(pages.length).fill(0);
  [...pages].sort((a, b) => all[a].id.localeCompare(all[b].id)).forEach((g, k) => {
    const t = (2 * Math.PI * k) / Math.max(1, pages.length);
    px[local.get(g)!] = Math.cos(t) * width * 0.35;
    py[local.get(g)!] = Math.sin(t) * h * 0.35;
  });
  const springs: Spring[] = [];
  const usedBy = new Map<number, number[]>();
  for (const e of input.edges) {
    const [a, b] = [index.get(e.a)!, index.get(e.b)!];
    if (e.kind !== 'term') springs.push([local.get(a)!, local.get(b)!, 1]);
    else {
      const [t, p] = isTerm[a] ? [a, b] : [b, a];
      usedBy.set(t, [...(usedBy.get(t) ?? []), local.get(p)!]);
    }
  }
  const shared = new Map<string, number>();
  for (const list of usedBy.values())
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const key = list[i] < list[j] ? `${list[i]}|${list[j]}` : `${list[j]}|${list[i]}`;
        shared.set(key, (shared.get(key) ?? 0) + 1);
      }
  for (const [key, count] of shared) {
    if (count < 2) continue;
    const [a, b] = key.split('|').map(Number);
    springs.push([a, b, 0.1 * Math.min(count, 5)]);
  }
  const k1 = Math.sqrt((width * h) / Math.max(1, pages.length)) * 0.8;
  relax(px, py, springs, px.map(() => true), k1, 2, iterations);

  // Fit the pages: 70 px of room on the sides for labels, 30 above and below, and a band for concepts.
  const mx = 70 + (terms.length ? width * 0.08 : 0);
  const my = 30 + (terms.length ? h * 0.08 : 0);
  const [minX, maxX, minY, maxY] = pages.length ? [Math.min(...px), Math.max(...px), Math.min(...py), Math.max(...py)] : [0, 0, 0, 0];
  const s = Math.min((width - 2 * mx) / Math.max(1, maxX - minX), (h - 2 * my) / Math.max(1, maxY - minY));
  const ox = (width - (maxX - minX) * s) / 2;
  const oy = (h - (maxY - minY) * s) / 2;
  pages.forEach((g, l) => {
    // Centred on the middle of the picture for step 2.
    x[g] = (px[l] - minX) * s + ox - width / 2;
    y[g] = (py[l] - minY) * s + oy - h / 2;
  });

  // 2. Concepts start next to the pages that use them; only they move.
  terms.forEach((t, k) => {
    const users = (usedBy.get(t) ?? []).map((l) => pages[l]);
    const a = (2 * Math.PI * k) / Math.max(1, terms.length);
    x[t] = (users.length ? users.reduce((sum, g) => sum + x[g], 0) / users.length : 0) + Math.cos(a) * 24;
    y[t] = (users.length ? users.reduce((sum, g) => sum + y[g], 0) / users.length : 0) + Math.sin(a) * 24;
  });
  if (terms.length) {
    const termSprings: Spring[] = [];
    for (const [t, users] of usedBy) for (const l of users) termSprings.push([t, pages[l], 1]);
    const k2 = Math.sqrt((width * h) / all.length) * 0.6;
    relax(x, y, termSprings, isTerm, k2, 0.05, iterations, [70 - width / 2, 30 - h / 2, width / 2 - 70, h / 2 - 30]);
  }

  const nodes: GraphNode[] = all.map((v, i) => {
    const r = Math.round((isTerm[i] ? 3 : 5) + 1.6 * Math.sqrt(degree[i]));
    const cy = Math.round(y[i] + h / 2);
    return { ...v, x: Math.round(x[i] + width / 2), y: cy, r, degree: degree[i], short: shortLabel(v.label), lx: 0, ly: 0, anchor: 'middle' };
  });
  placeLabels(nodes);
  return { nodes, edges: input.edges, width, height: h };
}

/** Titles longer than eleven characters are cut to ten and an ellipsis. */
export function shortLabel(s: string): string {
  const chars = [...s];
  return chars.length > 11 ? chars.slice(0, 10).join('') + '…' : s;
}

/** Rough width of a label: Chinese characters are square, Latin letters a bit over half as wide, plus the 4px halo. */
function labelWidth(s: string, size: number): number {
  let w = 8;
  for (const c of s) w += /[\u2e80-\uffff]/.test(c) ? size : size * 0.62;
  return w;
}

/**
 * Labels sit under their dots. Going from the busiest dot down, a label that would cover a label
 * already placed (or another dot) moves above its dot instead, if there is room there.
 */
function placeLabels(nodes: GraphNode[]): void {
  const overlap = (p: Box, q: Box) => Math.max(0, Math.min(p[2], q[2]) - Math.max(p[0], q[0])) * Math.max(0, Math.min(p[3], q[3]) - Math.max(p[1], q[1]));
  const placed: Box[] = [];
  const dots = nodes.map((n) => ({ id: n.id, kind: n.kind, box: [n.x - n.r, n.y - n.r, n.x + n.r, n.y + n.r] as Box }));
  // Pages first, so that hiding the concepts never leaves a page label moved for nothing.
  const order = [...nodes].sort((a, b) => Number(a.kind === 'term') - Number(b.kind === 'term') || b.degree - a.degree || a.id.localeCompare(b.id));
  for (const n of order) {
    const size = n.kind === 'term' ? 11.5 : 13;
    const w = labelWidth(n.short, size);
    // Below, above, right, left of the dot, in that order of preference: [x, baseline, anchor, box].
    const spots: [number, number, GraphNode['anchor'], Box][] = [
      [n.x, n.y + n.r + 14, 'middle', [n.x - w / 2, n.y + n.r + 14 - size, n.x + w / 2, n.y + n.r + 17]],
      [n.x, n.y - n.r - 6, 'middle', [n.x - w / 2, n.y - n.r - 6 - size, n.x + w / 2, n.y - n.r - 3]],
      [n.x + n.r + 4, n.y + 4, 'start', [n.x + n.r + 4, n.y + 4 - size, n.x + n.r + 4 + w, n.y + 7]],
      [n.x - n.r - 4, n.y + 4, 'end', [n.x - n.r - 4 - w, n.y + 4 - size, n.x - n.r - 4, n.y + 7]],
    ];
    const cost = (b: Box) =>
      placed.reduce((sum, p) => sum + overlap(p, b), 0) +
      dots.reduce((sum, d) => sum + (d.id !== n.id && (n.kind === 'term' || d.kind !== 'term') ? overlap(d.box, b) : 0), 0);
    // The first spot that covers nothing, else the one that covers least.
    const best = spots.find((spot) => cost(spot[3]) === 0) ?? spots.reduce((a, b) => (cost(b[3]) < cost(a[3]) ? b : a));
    [n.lx, n.ly, n.anchor] = [Math.round(best[0]), Math.round(best[1]), best[2]];
    placed.push(best[3]);
  }
}
