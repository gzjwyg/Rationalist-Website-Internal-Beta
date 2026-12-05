// Territory claims: each faction's soft hold on the stretch of arm (or rim arc) its systems sit on,
// so a few systems read as a region rather than as bubbles. No systems are invented; a claim point
// only gains strength from real systems near it along the arm. Shared by the WebGL field and the SVG.

import { ARMS, armAngle, armPoint } from './layout.ts';
import type { GalaxyData } from './types.ts';

/** A point of claim: plane position plus the systems it leans on, with their weights. */
export interface ClaimPt {
  x: number;
  y: number;
  f: number;
  src: [number, number][];
}

/** How far along the arm (in radius) a home system's claim reaches, and the minimum stretch. */
const REACH = 0.17;
const MIN_SPAN = 0.3;
/** Arc-length step between claim points. */
const STEP = 0.024;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const fall = (d: number, reach: number) => {
  const t = Math.min(1, Math.max(0, 1 - d / reach));
  return t * t * (3 - 2 * t);
};

export function buildClaims(data: GalaxyData): ClaimPt[] {
  const out: ClaimPt[] = [];
  data.factions.forEach((fa, f) => {
    const own = data.systems.map((s, i) => ({ s, i })).filter(({ s }) => s.f === f);
    if (!own.length) return;
    if (fa.foreign) {
      // Rim arc spanning the platform's entries, at least ±0.16 rad.
      const angs = own.map(({ s }) => Math.atan2(s.y, s.x));
      const mid = Math.atan2(angs.reduce((a, v) => a + Math.sin(v), 0), angs.reduce((a, v) => a + Math.cos(v), 0));
      const offs = angs.map((a) => wrap(a - mid));
      const lo = Math.min(-0.16, Math.min(...offs) - 0.1), hi = Math.max(0.16, Math.max(...offs) + 0.1);
      const rad = own.reduce((a, { s }) => a + Math.hypot(s.x, s.y), 0) / own.length;
      for (let o = lo; o <= hi + 1e-6; o += STEP / rad) {
        const src = own.map(({ i }, k): [number, number] => [i, fall(Math.abs(o - offs[k]) * rad, 0.24)]).filter((p) => p[1] > 0.01);
        if (src.length) out.push({ x: Math.cos(mid + o) * rad, y: Math.sin(mid + o) * rad, f, src });
      }
      return;
    }
    // Home factions: group systems by the arm they lie on, then claim a stretch of that arm.
    const groups = new Map<number, { i: number; r: number }[]>();
    for (const { s, i } of own) {
      const r = Math.hypot(s.x, s.y);
      const a = Math.atan2(s.y, s.x);
      let best = 0, bd = 9;
      for (let k = 0; k < ARMS; k++) {
        const d = Math.abs(wrap(a - armAngle(k, r)));
        if (d < bd) [bd, best] = [d, k];
      }
      groups.set(best, [...(groups.get(best) ?? []), { i, r }]);
    }
    for (const [k, list] of groups) {
      const rs = list.map((p) => p.r);
      const r0 = Math.max(0.15, Math.min(...rs) - 0.08);
      let r1 = Math.max(...rs) + REACH * 2;
      if (r1 - r0 < MIN_SPAN) r1 = r0 + MIN_SPAN;
      r1 = Math.min(r1, 1.05);
      let r = r0;
      while (r <= r1) {
        const src = list.map((p): [number, number] => [p.i, fall(Math.abs(r - p.r), r < p.r ? REACH * 0.6 : REACH * 2.3)]).filter((p) => p[1] > 0.01);
        const [x, y] = armPoint(k, r);
        if (src.length) out.push({ x, y, f, src });
        // Arc length per unit radius on the spiral is sqrt(1 + (r dθ/dr)²) = sqrt(1 + 2.1²).
        r += STEP / 2.33;
      }
    }
  });
  return out;
}
