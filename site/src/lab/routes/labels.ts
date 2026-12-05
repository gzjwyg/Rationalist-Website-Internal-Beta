// Greedy station-label placement shared by the 3D overlay (screen px) and the SVG map (map units).
// Labels are placed in priority order (hub, interchanges, then the rest). Each tries eight
// directions close to its station, then the same eight farther out with a short leader line; the
// cheapest box wins, scored by overlap with labels already placed, other stations, line tracks and
// the allowed bounds. A label that still collides drops its second line, and as a last resort is
// hidden (the caller reveals it on hover / focus).

export interface LabelIn {
  id: string;
  x: number;
  y: number;
  /** Full box (title + kind line) and compact box (title only). */
  w: number;
  h: number;
  wc: number;
  hc: number;
  /** Lower is placed first. */
  prio: number;
  /** Radius of the station glyph; the label rings start outside it. */
  r?: number;
}

export interface LabelOut {
  /** Box top-left relative to the station. */
  dx: number;
  dy: number;
  w: number;
  h: number;
  align: 'l' | 'c' | 'r';
  mode: 'full' | 'compact' | 'hidden';
  /** Leader end point relative to the station, when the label sits away from it. */
  leader: [number, number] | null;
  cand: number;
}

export interface PlaceOpts {
  /** Station glyphs to keep clear, as circles. */
  dots: { x: number; y: number; r: number }[];
  /** Points sampled along the drawn tracks (roughly evenly spaced). */
  samples: { x: number; y: number }[];
  bounds?: { x0: number; y0: number; x1: number; y1: number };
  /** Distance of the near and far rings from the station. */
  near: number;
  far: number;
  /** Cost of one track sample under a label. */
  trackCost?: number;
  prev?: Map<string, LabelOut>;
}

const DIRS: [number, number, number][] = [
  [1, 0, 0], [0, -1, 0.3], [0, 1, 0.35], [-1, 0, 0.5],
  [0.72, -0.72, 0.65], [0.72, 0.72, 0.7], [-0.72, -0.72, 0.85], [-0.72, 0.72, 0.9],
];

type Box = { x0: number; y0: number; x1: number; y1: number };

function boxFor(it: LabelIn, w: number, h: number, c: number, o: PlaceOpts) {
  const [ux, uy] = DIRS[c % 8];
  const r = (it.r ?? 0) + (c < 8 ? o.near : o.far);
  const ax = it.x + ux * r, ay = it.y + uy * r;
  const x0 = ux > 0.3 ? ax : ux < -0.3 ? ax - w : ax - w / 2;
  const y0 = uy > 0.3 ? ay : uy < -0.3 ? ay - h : ay - h / 2;
  const align: LabelOut['align'] = ux > 0.3 ? 'l' : ux < -0.3 ? 'r' : 'c';
  return { box: { x0, y0, x1: x0 + w, y1: y0 + h }, align };
}

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

export function placeLabels(items: LabelIn[], o: PlaceOpts): Map<string, LabelOut> {
  const out = new Map<string, LabelOut>();
  const placed: Box[] = [];
  const tc = o.trackCost ?? 1.2;
  const order = [...items].sort((a, b) => a.prio - b.prio);

  const evaluate = (it: LabelIn, w: number, h: number) => {
    let best = { cost: Infinity, hit: 0, c: 0, box: null as Box | null, align: 'l' as LabelOut['align'] };
    for (let c = 0; c < 16; c++) {
      const { box, align } = boxFor(it, w, h, c, o);
      let cost = DIRS[c % 8][2] + (c < 8 ? 0 : 4);
      let hit = 0;
      for (const p of placed) {
        const a = overlap(box, p);
        if (a > 0) hit += a;
      }
      cost += hit > 0 ? 40 + (hit / (h * h)) * 30 : 0;
      for (const d of o.dots) {
        if (d.x === it.x && d.y === it.y) continue;
        if (d.x + d.r > box.x0 && d.x - d.r < box.x1 && d.y + d.r > box.y0 && d.y - d.r < box.y1) cost += 25;
      }
      for (const s of o.samples) if (s.x > box.x0 && s.x < box.x1 && s.y > box.y0 && s.y < box.y1) cost += tc;
      if (o.bounds) {
        const b = o.bounds;
        const over = Math.max(0, b.x0 - box.x0) + Math.max(0, box.x1 - b.x1) + Math.max(0, b.y0 - box.y0) + Math.max(0, box.y1 - b.y1);
        cost += over * 0.6;
      }
      // Hysteresis: keep the previous choice unless something clearly better appears.
      const pv = o.prev?.get(it.id);
      if (pv && pv.cand === c && pv.mode !== 'hidden') cost -= 1.5;
      if (cost < best.cost) best = { cost, hit, c, box, align };
    }
    return best;
  };

  for (const it of order) {
    let mode: LabelOut['mode'] = 'full';
    let [w, h] = [it.w, it.h];
    let best = evaluate(it, w, h);
    if (best.hit > 0 && (it.wc < it.w || it.hc < it.h)) {
      const b2 = evaluate(it, it.wc, it.hc);
      if (b2.hit < best.hit) {
        best = b2;
        mode = 'compact';
        [w, h] = [it.wc, it.hc];
      }
    }
    if (best.hit > w * h * 0.05) mode = 'hidden';
    const box = best.box!;
    if (mode !== 'hidden') placed.push(box);
    const lx = Math.max(box.x0, Math.min(box.x1, it.x)), ly = Math.max(box.y0, Math.min(box.y1, it.y));
    out.set(it.id, {
      dx: box.x0 - it.x,
      dy: box.y0 - it.y,
      w,
      h,
      align: best.align,
      mode,
      leader: best.c >= 8 ? [lx - it.x, ly - it.y] : null,
      cand: best.c,
    });
  }
  return out;
}

/** Deterministic text-width estimate (CJK full width, Latin narrower), for SVG and fallbacks. */
export function textW(s: string, px: number, mono = false) {
  let w = 0;
  for (const ch of s) w += /[⺀-￯]/.test(ch) ? px : mono ? px * 0.6 : /[A-Z]/.test(ch) ? px * 0.68 : ch === ' ' ? px * 0.3 : px * 0.56;
  return w;
}

/** Hub first, then interchanges, then the rest; dimmed stations yield to lit ones. */
export function labelPrio(isHub: boolean, lines: number, dimmed = false) {
  return (isHub ? 0 : lines > 1 ? 1 : 2) + (dimmed ? 10 : 0);
}
