// Target shapes for the particle matter, generated on the CPU into RGBA float arrays (one texel per
// particle). xyz = position, w = part id (used by the sim shader for per-part transforms).
//
// "Local" shapes (nebula, emblem, wordmark, focus glyphs) are in normalised view units: x in
// [-1, 1] spans the shape's width, and the scene places them in front of the camera with a matrix.
// The constellation is in world units.

import type { LabData } from './types.ts';

export const PART = { none: 0, circle: 1, square: 2, cross: 3, cluster: 4, stream: 5, text: 6 } as const;

// Deterministic PRNG so shapes (and screenshots) are stable.
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(Math.PI * 2 * r());

/** A drifting cloud: a squashed gaussian blob with a few denser filaments. */
export function nebula(n: number): Float32Array {
  const out = new Float32Array(n * 4);
  const r = rng(11);
  for (let i = 0; i < n; i++) {
    const fil = r() < 0.35;
    const a = r() * Math.PI * 2;
    const rad = fil ? 0.5 + r() * 0.9 : Math.abs(gauss(r)) * 0.8;
    const x = Math.cos(a + (fil ? rad * 1.8 : 0)) * rad * 1.6;
    const y = Math.sin(a + (fil ? rad * 1.8 : 0)) * rad * 0.7;
    out.set([x + gauss(r) * 0.08, y + gauss(r) * 0.08, gauss(r) * 0.5, PART.none], i * 4);
  }
  return out;
}

/**
 * The emblem as thick 3D strokes: circle (territory), offset square frame (map), crosshair.
 * Units: the circle has radius 0.62 centred near the origin; the square's offset is applied in
 * the sim shader (so it can slip or snap) — here it is centred on the origin.
 */
type V2 = [number, number];
export const EMBLEM: { circle: V2; r: number; half: number; square: V2; cross: V2 } = {
  circle: [-0.053, -0.053],
  r: 0.62,
  half: 0.53,
  square: [0.018, 0.053],
  cross: [0.505, 0.513],
};
export function emblem(n: number): Float32Array {
  const out = new Float32Array(n * 4);
  const r = rng(23);
  const tube = 0.018;
  for (let i = 0; i < n; i++) {
    const u = r();
    let x: number, y: number, part: number;
    if (u < 0.46) {
      const a = r() * Math.PI * 2;
      x = EMBLEM.circle[0] + Math.cos(a) * EMBLEM.r;
      y = EMBLEM.circle[1] + Math.sin(a) * EMBLEM.r;
      part = PART.circle;
    } else if (u < 0.88) {
      // Square frame centred on the origin; the shader adds the (animatable) offset.
      const s = r() * 4, side = Math.floor(s), t = (s - side) * 2 - 1, h = EMBLEM.half;
      [x, y] = side === 0 ? [t * h, h] : side === 1 ? [h, t * h] : side === 2 ? [t * h, -h] : [-h, t * h];
      part = PART.square;
    } else {
      // Crosshair: small ring plus two bars, where map and territory disagree.
      const [cx, cy] = EMBLEM.cross;
      const k = r();
      if (k < 0.4) {
        const a = r() * Math.PI * 2;
        x = cx + Math.cos(a) * 0.055;
        y = cy + Math.sin(a) * 0.055;
      } else if (k < 0.7) {
        x = cx + (r() * 2 - 1) * 0.13;
        y = cy;
      } else {
        x = cx;
        y = cy + (r() * 2 - 1) * 0.13;
      }
      part = PART.cross;
    }
    // Thick stroke: a gaussian tube around the line, with depth.
    out.set([x + gauss(r) * tube, y + gauss(r) * tube, gauss(r) * tube * 2.2, part], i * 4);
  }
  return out;
}

const SERIF = '"Songti SC","Noto Serif CJK SC","Source Han Serif SC","STSong",serif';

/**
 * Rasterises text on a hidden canvas with the system serif and samples filled pixels into points.
 * Result is centred, with x spanning [-1, 1] (so the scene can fit it to a fraction of the view);
 * `aspect` is height / width.
 * With `mask`, only flagged particles get a point and the rest get w = 0.
 */
export function textPoints(text: string, n: number, mask?: Uint8Array, seed = 5): { pos: Float32Array; aspect: number } {
  const out = new Float32Array(n * 4);
  const fontPx = 160;
  const c = document.createElement('canvas');
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.font = `700 ${fontPx}px ${SERIF}`;
  const w = Math.ceil(g.measureText(text).width) + 20;
  const h = Math.ceil(fontPx * 1.3);
  c.width = w;
  c.height = h;
  g.font = `700 ${fontPx}px ${SERIF}`;
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillText(text, w / 2, h / 2);
  const px = g.getImageData(0, 0, w, h).data;
  const filled: number[] = [];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (px[(y * w + x) * 4 + 3] > 128) filled.push(x, y);
  const r = rng(seed);
  const scale = 2 / w;
  const count = filled.length / 2;
  for (let i = 0; i < n; i++) {
    if (mask && !mask[i]) continue;
    if (!count) break;
    const k = Math.floor(r() * count) * 2;
    const x = (filled[k] + r() - w / 2) * scale;
    const y = -(filled[k + 1] + r() - h / 2) * scale;
    out.set([x, y, gauss(r) * 0.012, PART.text], i * 4);
  }
  return { pos: out, aspect: h / w };
}

/**
 * The constellation: spherical clusters around every node, plus fine dust streams along links.
 * Returns the positions (world units) and, per particle, the node it belongs to (or the nearer
 * end of its link) so focus mode can pick the particles nearest a node.
 */
export function constellation(n: number, data: LabData, mapY: number, withNames: boolean) {
  const out = new Float32Array(n * 4);
  const owner = new Uint16Array(n);
  const r = rng(37);
  const nodes = data.nodes.map((nd, i) => ({ i, name: nd.kind === 'name' }));
  const use = nodes.filter((x) => withNames || !x.name);
  const P = (i: number, k: number) => data.pos[i * 3 + k] + (k === 1 ? mapY : 0);
  const links: number[] = [];
  for (let k = 0; k < data.links.length; k += 3) links.push(data.links[k], data.links[k + 1], data.links[k + 2]);
  const L = links.length / 3;
  // Weights: a term cluster counts 3, a name cluster 1; links share 40% of the particles.
  const weight = use.map((x) => (x.name ? 1 : 3));
  const total = weight.reduce((s, x) => s + x, 0);
  const clusterShare = L ? 0.6 : 1;
  let i = 0;
  const nClusters = Math.floor(n * clusterShare);
  use.forEach((x, k) => {
    const m = k === use.length - 1 ? nClusters - i : Math.floor((nClusters * weight[k]) / total);
    const rad = x.name ? 0.9 : 1.6;
    for (let j = 0; j < m && i < n; j++, i++) {
      // Dense core plus a soft shell.
      const shell = r() < 0.3;
      const u = shell ? rad * (1 + r() * 0.8) : rad * Math.cbrt(r()) * 0.9;
      const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1);
      out.set([P(x.i, 0) + u * Math.sin(ph) * Math.cos(th), P(x.i, 1) + u * Math.cos(ph), P(x.i, 2) + u * Math.sin(ph) * Math.sin(th), PART.cluster], i * 4);
      owner[i] = x.i;
    }
  });
  for (; i < n; i++) {
    const k = Math.floor(r() * L) * 3;
    let a = links[k], b = links[k + 1];
    if (!withNames && (data.nodes[a].kind === 'name' || data.nodes[b].kind === 'name')) [a, b] = [use[0].i, use[0].i];
    const t = r();
    const j = 0.12 + (links[k + 2] ? 0 : 0.08);
    out.set([
      P(a, 0) + (P(b, 0) - P(a, 0)) * t + gauss(r) * j,
      P(a, 1) + (P(b, 1) - P(a, 1)) * t + gauss(r) * j,
      P(a, 2) + (P(b, 2) - P(a, 2)) * t + gauss(r) * j,
      PART.stream,
    ], i * 4);
    owner[i] = t < 0.5 ? a : b;
  }
  return { pos: out, owner };
}

/**
 * Focus mask: flags roughly `share` of the particles whose constellation home is nearest the node,
 * using a distance histogram (no full sort).
 */
export function nearestMask(home: Float32Array, n: number, x: number, y: number, z: number, share: number): Uint8Array {
  const d = new Float32Array(n);
  let max = 0;
  for (let i = 0; i < n; i++) {
    const dx = home[i * 4] - x, dy = home[i * 4 + 1] - y, dz = home[i * 4 + 2] - z;
    d[i] = dx * dx + dy * dy + dz * dz;
    if (d[i] > max) max = d[i];
  }
  const BINS = 512;
  const hist = new Uint32Array(BINS);
  for (let i = 0; i < n; i++) hist[Math.min(BINS - 1, Math.floor((Math.sqrt(d[i] / max)) * BINS))]++;
  let acc = 0, cut = BINS;
  for (let b = 0; b < BINS; b++) {
    acc += hist[b];
    if (acc >= n * share) {
      cut = b + 1;
      break;
    }
  }
  const limit = (cut / BINS) ** 2 * max;
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = d[i] <= limit ? 1 : 0;
  return mask;
}
