// Deterministic geometry shared by the 3D core and the 2D fallback: the evidence field layout,
// the spoiler shell radius, and the Aizawa attractor the filaments flow along.

import type { CoreData, EvItem, SatSpec } from './types.ts';
import { SOURCE_LABEL } from './types.ts';

export const GLASS_R = 1.55;
export const RINGS = [1.78, 1.98, 2.2];
export const ORBIT_R = 2.5;
const FIELD_IN = 2.75;
const FIELD_SPAN = 3.4;

export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Radius of HPMOR chapter c in the field: chapters spiral outward, so a reading limit is a sphere. */
export function chapterRadius(c: number, chapters: number) {
  return FIELD_IN + FIELD_SPAN * Math.sqrt(Math.max(0, c) / chapters);
}

/** Spoiler shell radius for "read up to chapter ch" (null = finished, encloses everything). */
export function shellRadius(ch: number | null, chapters: number) {
  return ch === null ? FIELD_IN + FIELD_SPAN + 0.25 : chapterRadius(ch + 0.5, chapters);
}

/** Flat xyz per item. */
export function layoutField(data: CoreData): Float32Array {
  const r = rng(20261011);
  const out = new Float32Array(data.items.length * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  data.items.forEach((it, i) => {
    let x: number, y: number, z: number;
    if (it.k === 'hpmor') {
      // Fibonacci directions by chapter, radius by chapter: an outward spiral through the sphere.
      const c = it.c!;
      const yy = 1 - ((c - 0.5) / data.chapters) * 2;
      const rr = Math.sqrt(1 - yy * yy);
      const a = c * golden;
      const R = chapterRadius(c, data.chapters);
      x = Math.cos(a) * rr * R;
      y = yy * R * 0.82;
      z = Math.sin(a) * rr * R;
    } else if (it.k === 'term') {
      // Glossary: a wide equatorial band.
      const a = r() * Math.PI * 2;
      const R = 2.9 + r() * 3.6;
      x = Math.cos(a) * R;
      z = Math.sin(a) * R;
      y = (r() - 0.5) * 0.9 * (1 + R * 0.08);
    } else {
      // Site pieces: close to the core, inside any reading limit (they carry no spoilers).
      const a = r() * Math.PI * 2;
      const e = (r() - 0.5) * 1.3;
      const R = 2.35 + r() * 0.45;
      x = Math.cos(a) * Math.cos(e) * R;
      y = Math.sin(e) * R;
      z = Math.sin(a) * Math.cos(e) * R;
    }
    out.set([x, y, z], i * 3);
  });
  return out;
}

/** Picks the evidence point a citation detaches from: the chapter, the page, or a point of its kind. */
export function satellitesFor(
  data: CoreData,
  cites: { n: number; source_type: string; title: string; chapter: number | null; local_url: string | null }[],
): SatSpec[] {
  const used = new Set<number>();
  const kindOf: Record<string, EvItem['k']> = { article: 'article', podcast: 'podcast', faq: 'faq', hpmor: 'hpmor' };
  return cites.map((c) => {
    let from = -1;
    if (c.source_type === 'hpmor' && c.chapter) from = data.items.findIndex((it) => it.k === 'hpmor' && it.c === c.chapter);
    if (from < 0 && c.local_url) {
      const path = c.local_url.split('#')[0];
      from = data.items.findIndex((it) => it.k !== 'term' && it.k !== 'hpmor' && path.startsWith(it.u));
    }
    if (from < 0) {
      const k = kindOf[c.source_type];
      const pool = data.items.map((it, i) => (it.k === (k ?? 'directory') || (!k && it.k !== 'hpmor') ? i : -1)).filter((i) => i >= 0 && !used.has(i));
      let h = 0;
      for (const ch of c.title + c.n) h = (h * 31 + ch.charCodeAt(0)) | 0;
      from = pool.length ? pool[Math.abs(h) % pool.length] : c.n;
    }
    used.add(from);
    return { n: c.n, from, label: `${SOURCE_LABEL[c.source_type] ?? '资料'} ${String(c.n).padStart(2, '0')}` };
  });
}

/**
 * Integrates the Aizawa attractor (RK4). Returns xyz triples, re-oriented so its axis is vertical
 * and scaled to fit inside the glass sphere.
 */
export function attractor(count: number, dt = 0.011, seed = 1): Float32Array {
  const a = 0.95, b = 0.7, c = 0.6, d = 3.5, e = 0.25, f = 0.1;
  const der = (x: number, y: number, z: number): [number, number, number] => [
    (z - b) * x - d * y,
    d * x + (z - b) * y,
    c + a * z - (z * z * z) / 3 - (x * x + y * y) * (1 + e * z) + f * z * x * x * x,
  ];
  let x = 0.1 * seed, y = 0, z = 0;
  const out = new Float32Array(count * 3);
  const step = () => {
    const k1 = der(x, y, z);
    const k2 = der(x + (k1[0] * dt) / 2, y + (k1[1] * dt) / 2, z + (k1[2] * dt) / 2);
    const k3 = der(x + (k2[0] * dt) / 2, y + (k2[1] * dt) / 2, z + (k2[2] * dt) / 2);
    const k4 = der(x + k3[0] * dt, y + k3[1] * dt, z + k3[2] * dt);
    x += ((k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]) * dt) / 6;
    y += ((k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]) * dt) / 6;
    z += ((k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]) * dt) / 6;
  };
  for (let i = 0; i < 2000; i++) step(); // settle onto the attractor
  const s = 0.78;
  for (let i = 0; i < count; i++) {
    step();
    out[i * 3] = x * s;
    out[i * 3 + 1] = (z - 0.74) * s;
    out[i * 3 + 2] = y * s;
  }
  return out;
}
