// A procedural star catalogue in galactic coordinates: magnitudes follow the real count slope
// (many faint, few bright), faint stars crowd the galactic plane, colours come from a blackbody ramp.

export interface Catalogue {
  count: number;
  /** xyz per star, galactic frame. */
  dir: Float32Array;
  /** Flux relative to a magnitude-6 star, then the per-star twinkle seed. */
  flux: Float32Array;
  /** rgb, normalised. */
  rgb: Uint8Array;
}

export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Approximate sRGB of a blackbody at T kelvin, 0..1 (after Tanner Helland's fit). */
export function blackbody(T: number): [number, number, number] {
  const t = T / 100;
  const c = (v: number) => Math.max(0, Math.min(1, v));
  const r = t <= 66 ? 1 : c(1.292936 * Math.pow(t - 60, -0.1332047));
  const g = t <= 66 ? c(0.3900816 * Math.log(t) - 0.6318414) : c(1.1298909 * Math.pow(t - 60, -0.0755148));
  const b = t >= 66 ? 1 : t <= 19 ? 0 : c(0.5432068 * Math.log(t - 10) - 1.1962541);
  return [r, g, b];
}

function temperature(m: number, u: number, v: number): number {
  if (m < 2.2) {
    if (u < 0.42) return 9500 + v * 16000;
    if (u < 0.72) return 3300 + v * 1100;
    return 5000 + v * 3000;
  }
  if (u < 0.42) return 3500 + v * 1300;
  if (u < 0.8) return 4800 + v * 1400;
  if (u < 0.94) return 6200 + v * 2600;
  return 9000 + v * 15000;
}

const SLOPE = 0.45;

export function makeCatalogue(count: number, seed = 1729): Catalogue {
  const rand = rng(seed);
  const dir = new Float32Array(count * 3);
  const flux = new Float32Array(count * 2);
  const rgb = new Uint8Array(count * 3);
  const mMin = -1.4;
  const mMax = 6.5 + Math.log10(count / 9000) / SLOPE;
  const span = Math.pow(10, SLOPE * (mMax - mMin)) - 1;
  for (let i = 0; i < count; i++) {
    const m = mMin + Math.log10(1 + rand() * span) / SLOPE;
    // Fainter stars are more concentrated toward the plane.
    const inBand = rand() < 0.12 + 0.55 * Math.min(1, Math.max(0, (m - 3) / 6));
    let x: number, y: number, z: number;
    if (inBand) {
      const l = rand() < 0.45 ? gauss(rand) * 0.85 : (rand() * 2 - 1) * Math.PI;
      const sb = 0.045 + 0.1 * Math.exp((-l * l) / 0.35);
      const b = Math.log(1 - rand() * 0.999) * sb * (rand() < 0.5 ? -1 : 1);
      x = Math.cos(b) * Math.cos(l);
      y = Math.cos(b) * Math.sin(l);
      z = Math.sin(b);
    } else {
      z = rand() * 2 - 1;
      const a = rand() * Math.PI * 2, r = Math.sqrt(1 - z * z);
      x = Math.cos(a) * r;
      y = Math.sin(a) * r;
    }
    dir.set([x, y, z], i * 3);
    flux[i * 2] = Math.pow(10, -0.4 * (m - 6));
    flux[i * 2 + 1] = rand();
    const bb = blackbody(temperature(m, rand(), rand()));
    // Stars read mostly white to the eye: keep 65% of the hue.
    const lum = 0.2126 * bb[0] + 0.7152 * bb[1] + 0.0722 * bb[2] || 1;
    const col = bb.map((v) => 0.35 + 0.65 * (v / lum));
    const mx = Math.max(...col);
    rgb.set(col.map((v) => Math.round((v / mx) * 255)), i * 3);
  }
  return { count, dir, flux, rgb };
}

function gauss(rand: () => number) {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}
