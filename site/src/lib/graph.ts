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
  /** The label as drawn (long titles cut short), and its baseline: below the dot, or above it when that would cover another label. */
  short: string;
  ly: number;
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
  const nodes = new Map<string, Omit<GraphNode, 'x' | 'y' | 'r' | 'degree' | 'short' | 'ly'>>();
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

/**
 * Fruchterman–Reingold layout, deterministic: the same site gives the same picture. Lines pull, dots
 * push apart, and a strong pull to the middle keeps groups that share no line (the AI articles, say)
 * next to the rest instead of drifting to a far corner, which would shrink everything else when the
 * picture is scaled into width × height. (Settings picked by drawing the real site several ways.)
 */
export function layout(input: ReturnType<typeof graphData>, width = 1000, height = 640, iterations = 400): Graph {
  const gravity = 2;
  const n = input.nodes.length;
  const ids = input.nodes.map((v) => v.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const degree = new Array(n).fill(0);
  for (const e of input.edges) {
    degree[index.get(e.a)!]++;
    degree[index.get(e.b)!]++;
  }
  // Start on a circle in id order (stable from build to build).
  const order = [...ids.keys()].sort((a, b) => ids[a].localeCompare(ids[b]));
  const x = new Array(n).fill(0);
  const y = new Array(n).fill(0);
  order.forEach((i, k) => {
    const t = (2 * Math.PI * k) / Math.max(1, n);
    x[i] = Math.cos(t) * width * 0.35;
    y[i] = Math.sin(t) * height * 0.35;
  });
  const k = Math.sqrt((width * height) / Math.max(1, n)) * 0.8;
  for (let it = 0; it < iterations; it++) {
    const temp = (width / 8) * (1 - it / iterations) + 0.5;
    const dx = new Array(n).fill(0);
    const dy = new Array(n).fill(0);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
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
    for (const e of input.edges) {
      const i = index.get(e.a)!;
      const j = index.get(e.b)!;
      const ex = x[i] - x[j];
      const ey = y[i] - y[j];
      const d = Math.max(0.01, Math.hypot(ex, ey));
      const f = ((d * d) / k) * (e.kind === 'term' ? 0.5 : 1);
      dx[i] -= (ex / d) * f;
      dy[i] -= (ey / d) * f;
      dx[j] += (ex / d) * f;
      dy[j] += (ey / d) * f;
    }
    for (let i = 0; i < n; i++) {
      dx[i] -= x[i] * gravity;
      dy[i] -= y[i] * gravity;
      const d = Math.hypot(dx[i], dy[i]);
      if (d > 0) {
        x[i] += (dx[i] / d) * Math.min(d, temp);
        y[i] += (dy[i] / d) * Math.min(d, temp);
      }
    }
  }
  // Fit: 70 px of room on the sides for labels, 30 above and below.
  const [minX, maxX, minY, maxY] = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)];
  const sx = (width - 140) / Math.max(1, maxX - minX);
  const sy = (height - 60) / Math.max(1, maxY - minY);
  const s = Math.min(sx, sy);
  const ox = (width - (maxX - minX) * s) / 2;
  const oy = (height - (maxY - minY) * s) / 2;
  const nodes: GraphNode[] = input.nodes.map((v, i) => {
    const r = Math.round((v.kind === 'term' ? 3 : 5) + 1.6 * Math.sqrt(degree[i]));
    const cy = Math.round((y[i] - minY) * s + oy);
    return { ...v, x: Math.round((x[i] - minX) * s + ox), y: cy, r, degree: degree[i], short: shortLabel(v.label), ly: cy + r + 14 };
  });
  placeLabels(nodes);
  return { nodes, edges: input.edges, width, height };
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
  type Box = [number, number, number, number]; // left, top, right, bottom
  const hit = (p: Box, q: Box) => p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
  const placed: Box[] = [];
  const dots = nodes.map((n) => ({ id: n.id, box: [n.x - n.r, n.y - n.r, n.x + n.r, n.y + n.r] as Box }));
  const order = [...nodes].sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id));
  for (const n of order) {
    const size = n.kind === 'term' ? 11.5 : 13;
    const half = labelWidth(n.short, size) / 2;
    const box = (base: number): Box => [n.x - half, base - size, n.x + half, base + 3];
    const clear = (b: Box) => !placed.some((p) => hit(p, b)) && !dots.some((d) => d.id !== n.id && hit(d.box, b));
    const below = box(n.y + n.r + 14);
    const above = box(n.y - n.r - 6);
    const choice = clear(below) || !clear(above) ? below : above;
    n.ly = choice[3] - 3;
    placed.push(choice);
  }
}
