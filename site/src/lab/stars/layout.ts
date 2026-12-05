// Where the chapter stars sit. Wide screens: an inward spiral in a tangent plane around the
// constellation centre (chapter 1 at the rim, the last chapter at the core). Narrow portrait screens:
// a long, gently winding river that climbs from just above the planet's limb over the zenith.
// Shared by the sky and the 2D map.

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Layout {
  /**
   * spiral: `pts` are tangent-plane coordinates (x right, y up), roughly within ±0.65.
   * river: `pts` are angles in radians, x across the river, y the elevation along the meridian.
   */
  kind: 'spiral' | 'river';
  pts: [number, number][];
  /** Smooth path through all chapters; `s` is the chapter parameter (0 = chapter 1). */
  path: { x: number; y: number; s: number }[];
}

export function spiral(n: number, aspect: number): Layout {
  const rand = rng(122);
  const turns = Math.min(2.3, Math.max(0.32, n / 52));
  const r0 = n > 12 ? 0.07 : 0.3;
  const r1 = 0.62;
  const k = (r1 - r0) / (turns * Math.PI * 2);
  // Even spacing along the arc: arc length s(θ) = r0·θ + k·θ²/2.
  const total = r0 * turns * Math.PI * 2 + (k * (turns * Math.PI * 2) ** 2) / 2;
  const portrait = aspect < 0.9;
  const sx = portrait ? 0.7 : 1.08;
  const sy = portrait ? 1.0 : 0.72;
  const tilt = portrait ? 0.35 : -0.42;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const s = n === 1 ? 0 : (1 - i / (n - 1)) * total;
    const th = (-r0 + Math.sqrt(r0 * r0 + 2 * k * s)) / k;
    const r = (r0 + k * th) * (1 + 0.035 * Math.sin(th * 3 + 1.3)) + (rand() - 0.5) * 0.018;
    const a = th + 0.9;
    const x = Math.cos(a) * r * sx, y = Math.sin(a) * r * sy;
    pts.push([x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)]);
  }
  // Centre the figure, so short works sit in the middle of the view too.
  const cx = (Math.min(...pts.map((p) => p[0])) + Math.max(...pts.map((p) => p[0]))) / 2;
  const cy = (Math.min(...pts.map((p) => p[1])) + Math.max(...pts.map((p) => p[1]))) / 2;
  for (const p of pts) {
    p[0] -= cx;
    p[1] -= cy;
  }
  return { kind: 'spiral', pts, path: smoothPath(pts) };
}

/** River step along the meridian per chapter (radians), and where chapter 1 sits. */
export const RIVER_STEP = 0.022;
export const RIVER_A0 = -0.55;
/** Screen spacing between neighbouring river stars (CSS px): a comfortable tap target. */
export const RIVER_PX = 46;

export function river(n: number): Layout {
  const rand = rng(57);
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const x = 0.036 * Math.sin(i * 0.07 + 0.6) + 0.014 * Math.sin(i * 0.19 + 2.1) + (rand() - 0.5) * 0.003;
    pts.push([x, RIVER_A0 + i * RIVER_STEP + (rand() - 0.5) * 0.002]);
  }
  return { kind: 'river', pts, path: smoothPath(pts) };
}

/** Narrow portrait screens get the river; everything else the spiral. */
export const wantsRiver = (w: number, h: number) => w < 640 && w / Math.max(1, h) < 0.8;

/** Catmull-Rom through the stars; `s` is the chapter parameter. */
function smoothPath(pts: [number, number][]): Layout['path'] {
  const n = pts.length;
  const path: Layout['path'] = [];
  const P = (i: number) => pts[Math.max(0, Math.min(n - 1, i))];
  const SUB = 8;
  for (let i = 0; i < n - 1; i++) {
    const [p0, p1, p2, p3] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
    for (let j = 0; j < SUB; j++) {
      const t = j / SUB, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      path.push({ x: f(p0[0], p1[0], p2[0], p3[0]), y: f(p0[1], p1[1], p2[1], p3[1]), s: i + t });
    }
  }
  if (n) path.push({ x: pts[n - 1][0], y: pts[n - 1][1], s: n - 1 });
  return path;
}
