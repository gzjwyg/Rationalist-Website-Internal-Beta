// Galaxy geometry shared by the build-time placement (data.ts), the WebGL dust and the 2D fallback.
// Plane units: the disc has radius ~1; foreign territories sit on the rim at ~1.16.

export const ARMS = 4;
/** Arm k: 0 文库, 1 小说, 2 播客, 3 the outer frontier arm (long works such as HPMOR). */
export const ARM_LIBRARY = 0;
export const ARM_FICTION = 1;
export const ARM_PODCASTS = 2;
export const ARM_FRONTIER = 3;
const WIND = 2.1;
const R0 = 0.12;
/** Half-size of the square the territory field covers. */
export const EXTENT = 1.36;

/** Angle of arm k's centre line at radius r (a logarithmic spiral). */
export function armAngle(k: number, r: number): number {
  return (k * Math.PI) / 2 + 0.35 + Math.log(Math.max(r, 0.02) / R0) * WIND;
}

/** A point on arm k at radius r, pushed sideways by `lat` plane units. */
export function armPoint(k: number, r: number, lat = 0): [number, number] {
  const a = armAngle(k, r) + lat / Math.max(r, 0.05);
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** FNV-1a: stable 32-bit seed from a key. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a small seeded generator returning [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Roughly normal sample (sum of three uniforms). */
export function gauss(r: () => number): number {
  return (r() + r() + r() - 1.5) / 0.5;
}
