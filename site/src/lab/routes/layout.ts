// Automatic octilinear layout of the reading-guide network: every line starts at a central hub and
// walks outward on an integer grid, one station per step, turning only by multiples of 45°.
// A station already placed by an earlier line (an interchange) becomes an anchor: the walk bends
// towards it and joins it with an octilinear dog-leg. Edges shared by several lines are drawn as
// parallel offset tracks. Nothing here knows about the demo content.

import type { RoutesData } from './data.ts';

export type P = [number, number];
export const HUB = '#hub';

const D8: P[] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const STEP = 2;
const FILLET = 0.32;

export interface LayoutNode {
  id: string;
  p: P;
  /** Indices of the lines serving this station. */
  lines: number[];
}

export interface LayoutLine {
  /** Corner points (grid units, offsets applied); corners[0] is at the hub. */
  corners: P[];
  /** Index into `corners` of each stop, in order. */
  stopIdx: number[];
  /** Densely sampled, filleted path with arc length. */
  dense: { x: number; y: number; s: number }[];
  /** Arc length of the hub (0) followed by each stop. */
  stopS: number[];
  len: number;
}

export interface Layout {
  nodes: Map<string, LayoutNode>;
  lines: LayoutLine[];
  box: { x0: number; y0: number; x1: number; y1: number };
}

const key = (p: P) => `${p[0]},${p[1]}`;
const oct = (a: P, b: P) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const edgeKey = (a: string, b: string) => (a < b ? `${a}\n${b}` : `${b}\n${a}`);

/** Grid cells covered by an octilinear polyline. */
function cells(route: P[]): P[] {
  const out: P[] = [];
  for (let i = 0; i + 1 < route.length; i++) {
    const [a, b] = [route[i], route[i + 1]];
    const n = oct(a, b);
    for (let k = i ? 1 : 0; k <= n; k++) out.push([a[0] + (Math.sign(b[0] - a[0]) * k), a[1] + (Math.sign(b[1] - a[1]) * k)]);
  }
  return out;
}

export function layoutNetwork(data: RoutesData, opts: { portrait?: boolean; gap?: number } = {}): Layout {
  const gap = opts.gap ?? 0.34;
  const pos = new Map<string, P>([[HUB, [0, 0]]]);
  const stationAt = new Map<string, string>([[key([0, 0]), HUB]]);
  const edgeCells = new Set<string>();
  const routes = new Map<string, P[]>(); // canonical: from the smaller id to the larger
  const users = new Map<string, number[]>();
  const n = data.lines.length;

  const mark = (route: P[]) => cells(route).forEach((c) => edgeCells.add(key(c)));
  const pathCost = (route: P[]) => {
    let s = 0;
    const cs = cells(route);
    cs.slice(1, -1).forEach((c) => {
      if (stationAt.has(key(c))) s += 60;
      if (edgeCells.has(key(c))) s += 5;
    });
    return s;
  };
  // Join a and b with an octilinear dog-leg (diagonal first or straight first); if both cut
  // through stations or tracks, detour through one waypoint near the pair.
  const legs = (a: P, b: P): P[][] => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.min(Math.abs(dx), Math.abs(dy));
    const m1: P = [a[0] + Math.sign(dx) * d, a[1] + Math.sign(dy) * d];
    const m2: P = [b[0] - Math.sign(dx) * d, b[1] - Math.sign(dy) * d];
    const clean = (r: P[]) => r.filter((p, i, all) => !i || key(p) !== key(all[i - 1]));
    return [clean([a, m1, b]), clean([a, m2, b])];
  };
  const routeCost = (r: P[]) => {
    let len = 0, bends = 0;
    for (let i = 1; i < r.length; i++) {
      len += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
      if (i > 1) {
        const ax = r[i - 1][0] - r[i - 2][0], ay = r[i - 1][1] - r[i - 2][1];
        const bx = r[i][0] - r[i - 1][0], by = r[i][1] - r[i - 1][1];
        const cos = (ax * bx + ay * by) / Math.hypot(ax, ay) / Math.hypot(bx, by);
        if (cos > 0.999) continue;
        bends += cos < -0.1 ? 6 : 1;
      }
    }
    return pathCost(r) + len * 0.35 + bends * 1.2;
  };
  const dogleg = (a: P, b: P): P[] => {
    let best = legs(a, b).sort((x, y) => routeCost(x) - routeCost(y))[0];
    let bestCost = routeCost(best);
    if (bestCost < 30) return best;
    const [x0, x1] = [Math.min(a[0], b[0]) - 3, Math.max(a[0], b[0]) + 3];
    const [y0, y1] = [Math.min(a[1], b[1]) - 3, Math.max(a[1], b[1]) + 3];
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const m: P = [x, y];
        if (stationAt.has(key(m))) continue;
        for (const r1 of legs(a, m)) {
          for (const r2 of legs(m, b)) {
            const r = [...r1, ...r2.slice(1)];
            const simple = r.filter((p, i) => {
              const q = r[i - 1], o = r[i + 1];
              return !q || !o || Math.abs((p[0] - q[0]) * (o[1] - p[1]) - (p[1] - q[1]) * (o[0] - p[0])) > 1e-9;
            });
            const c = routeCost(simple);
            if (c < bestCost) [best, bestCost] = [simple, c];
          }
        }
      }
    }
    return best;
  };

  data.lines.forEach((line, li) => {
    let heading = Math.round((li * 8) / Math.max(1, n)) % 8;
    let prev = HUB;
    line.stops.forEach((stop, k) => {
      const p = pos.get(prev)!;
      if (!pos.has(stop.id)) {
        let anchor: P | null = null;
        let ahead = 0;
        for (let j = k + 1; j < line.stops.length; j++) {
          const q = pos.get(line.stops[j].id);
          if (q) {
            anchor = q;
            ahead = j - k;
            break;
          }
        }
        let best: { c: P; d: number } | null = null;
        let bestScore = Infinity;
        for (const turn of [0, 1, -1, 2, -2, 3, -3]) {
          for (const len of [STEP, STEP + 1, STEP + 2]) {
            const d = (heading + turn + 8) % 8;
            const c: P = [p[0] + D8[d][0] * len, p[1] + D8[d][1] * len];
            let score = Math.abs(turn) * 1.2 + (len - STEP) * 0.9 + pathCost([p, c]);
            if (stationAt.has(key(c))) score += 100;
            if (edgeCells.has(key(c))) score += 30;
            for (let ex = -1; ex <= 1; ex++) for (let ey = -1; ey <= 1; ey++) if ((ex || ey) && stationAt.has(key([c[0] + ex, c[1] + ey]))) score += 8;
            if (anchor) score += Math.abs(oct(c, anchor) - ahead * STEP) * 0.7;
            score -= 0.15 * (oct(c, [0, 0]) - oct(p, [0, 0]));
            if (score < bestScore) {
              bestScore = score;
              best = { c, d };
            }
          }
        }
        pos.set(stop.id, best!.c);
        stationAt.set(key(best!.c), stop.id);
        heading = best!.d;
      }
      const ek = edgeKey(prev, stop.id);
      if (!routes.has(ek)) {
        const [a, b] = prev < stop.id ? [prev, stop.id] : [stop.id, prev];
        const r = dogleg(pos.get(a)!, pos.get(b)!);
        routes.set(ek, r);
        mark(r);
      }
      const u = users.get(ek) ?? [];
      if (!u.includes(li)) u.push(li);
      users.set(ek, u);
      prev = stop.id;
    });
  });

  // Phones: a tall network fits a portrait screen better. A quarter turn keeps it octilinear.
  let rot = (p: P): P => p;
  if (opts.portrait) {
    let [x0, y0, x1, y1] = [0, 0, 0, 0];
    pos.forEach(([x, y]) => ((x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y))));
    if (x1 - x0 > y1 - y0) rot = ([x, y]) => [-y, x];
  }

  const nodes = new Map<string, LayoutNode>();
  pos.forEach((p, id) => nodes.set(id, { id, p: rot(p), lines: [] }));
  const lines: LayoutLine[] = data.lines.map((line, li) => {
    const ids = [HUB, ...line.stops.map((s) => s.id)];
    ids.forEach((id) => {
      const nd = nodes.get(id)!;
      if (!nd.lines.includes(li)) nd.lines.push(li);
    });
    const corners: P[] = [];
    const stopIdx: number[] = [];
    for (let k = 0; k + 1 < ids.length; k++) {
      const ek = edgeKey(ids[k], ids[k + 1]);
      const u = users.get(ek)!;
      let r = offset(routes.get(ek)!.map(rot), (u.indexOf(li) - (u.length - 1) / 2) * gap);
      if (ids[k] > ids[k + 1]) r = r.reverse();
      const last = corners.at(-1);
      if (last && Math.hypot(last[0] - r[0][0], last[1] - r[0][1]) < 1e-6) r = r.slice(1);
      corners.push(...r);
      stopIdx.push(corners.length - 1);
    }
    return { corners, stopIdx, ...sample(corners, stopIdx) };
  });

  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (x: number, y: number) => {
    box.x0 = Math.min(box.x0, x);
    box.y0 = Math.min(box.y0, y);
    box.x1 = Math.max(box.x1, x);
    box.y1 = Math.max(box.y1, y);
  };
  nodes.forEach((nd) => grow(nd.p[0], nd.p[1]));
  lines.forEach((l) => l.corners.forEach(([x, y]) => grow(x, y)));
  return { nodes, lines, box };
}

/** Parallel copy of a polyline at signed distance d (mitred corners). */
function offset(pts: P[], d: number): P[] {
  if (!d) return pts.map((p) => [...p] as P);
  const normals = pts.slice(1).map((b, i) => {
    const a = pts[i];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] as P;
  });
  return pts.map((p, i) => {
    const n1 = normals[Math.max(0, i - 1)], n2 = normals[Math.min(normals.length - 1, i)];
    let mx = n1[0] + n2[0], my = n1[1] + n2[1];
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml;
    my /= ml;
    const k = d / Math.max(0.5, mx * n1[0] + my * n1[1]);
    return [p[0] + mx * k, p[1] + my * k];
  });
}

/** Dense samples with small fillets at bends, plus the arc length of every stop. */
function sample(corners: P[], stopIdx: number[]) {
  const dense: { x: number; y: number; s: number }[] = [];
  const at: number[] = [];
  let s = 0;
  const push = (x: number, y: number) => {
    const last = dense.at(-1);
    if (last) s += Math.hypot(x - last.x, y - last.y);
    if (!last || s - last.s > 1e-6) dense.push({ x, y, s });
  };
  corners.forEach((c, i) => {
    const a = corners[i - 1], b = corners[i + 1];
    if (!a || !b) {
      push(c[0], c[1]);
      at[i] = s;
      return;
    }
    const la = Math.hypot(c[0] - a[0], c[1] - a[1]), lb = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const ia: P = [(c[0] - a[0]) / la, (c[1] - a[1]) / la], ob: P = [(b[0] - c[0]) / lb, (b[1] - c[1]) / lb];
    const straight = Math.abs(ia[0] * ob[1] - ia[1] * ob[0]) < 1e-4 && ia[0] * ob[0] + ia[1] * ob[1] > 0;
    const r = Math.min(FILLET, la * 0.45, lb * 0.45);
    if (straight || r < 0.02) {
      push(c[0], c[1]);
      at[i] = s;
      return;
    }
    const p0: P = [c[0] - ia[0] * r, c[1] - ia[1] * r], p2: P = [c[0] + ob[0] * r, c[1] + ob[1] * r];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, u = 1 - t;
      push(u * u * p0[0] + 2 * u * t * c[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p2[1]);
      if (k === 3) at[i] = s;
    }
  });
  return { dense, stopS: [0, ...stopIdx.map((i) => at[i])], len: s };
}

/** Point and unit tangent at arc length s along a sampled line. */
export function pointAt(l: LayoutLine, s: number): { x: number; y: number; tx: number; ty: number } {
  const d = l.dense;
  s = Math.max(0, Math.min(l.len, s));
  let lo = 0, hi = d.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (d[m].s <= s) lo = m;
    else hi = m;
  }
  const a = d[lo], b = d[hi];
  const t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, tx: (b.x - a.x) / len, ty: (b.y - a.y) / len };
}

export type Side = 'up' | 'down' | 'right' | 'left';

/** Where each station's name goes: alternating above/below along horizontal runs, beside otherwise. */
export function labelSides(layout: Layout, data: RoutesData): Map<string, Side> {
  const out = new Map<string, Side>();
  const cx = (layout.box.x0 + layout.box.x1) / 2;
  layout.nodes.forEach((nd, id) => {
    if (id === HUB) return out.set(id, 'down');
    const li = nd.lines[0];
    const k = data.lines[li].stops.findIndex((s) => s.id === id);
    const t = pointAt(layout.lines[li], layout.lines[li].stopS[k + 1] - 0.05);
    if (Math.abs(t.tx) > Math.abs(t.ty) * 1.5) out.set(id, k % 2 ? 'down' : 'up');
    else out.set(id, nd.p[0] < cx - 1 && Math.abs(t.tx) < 0.2 ? 'left' : 'right');
  });
  return out;
}
