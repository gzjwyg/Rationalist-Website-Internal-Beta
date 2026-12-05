// Spectrum sources for the tunnel and HUD. Everything downstream reads one Uint8Array of BANDS
// values (0..255), whether it came from the real AnalyserNode, the synthetic voice model used for
// screenshots, or the idle "deep-space static".

import type { CommsBlock } from './data.ts';

export const BANDS = 64;
/** Loudness samples per transcript packet (its waveform glyph in the tunnel). */
export const SHAPE = 8;

/** Integer hash → [0, 1). Deterministic so shots are stable. */
export function hash(a: number, b = 0): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 1D value noise. */
function vnoise(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash(i, seed) * (1 - u) + hash(i + 1, seed) * u;
}

/** Index of the block being spoken at t (the last one that has started), or -1 before the first. */
export function activeBlock(blocks: CommsBlock[], t: number): number {
  let k = -1;
  for (let i = 0; i < blocks.length; i++) if (blocks[i].start <= t + 1e-3) k = i;
  return k;
}

/** 0 for speaker A (amber), 1 for B (cyan); anything else alternates by block. */
export function speakerIndex(blocks: CommsBlock[], k: number): number {
  if (k < 0) return 0;
  const s = blocks[k].speaker.toUpperCase();
  if (s === 'A') return 0;
  if (s === 'B') return 1;
  return k % 2;
}

/**
 * Synthetic voice spectrum at time t: a harmonic stack with two drifting formants, gated by a
 * syllable rhythm and silent in the short gaps between transcript blocks. Speaker B sits higher.
 */
export function voiceSpectrum(t: number, blocks: CommsBlock[], duration: number, out: Uint8Array): number {
  const k = activeBlock(blocks, t);
  const spk = speakerIndex(blocks, k);
  const end = k >= 0 && k + 1 < blocks.length ? blocks[k + 1].start : duration || t + 10;
  const inBlock = k >= 0 ? Math.min(t - blocks[k].start, end - t) : -1;
  // Fade in over 0.25 s after a block starts, out over the last 0.9 s before the next.
  const gate = k < 0 ? 0 : Math.max(0, Math.min(1, (t - blocks[k].start) / 0.25, (end - t - 0.2) / 0.7));
  const syl = 4.2 + spk * 0.9;
  const ph = t * syl + vnoise(t * 1.3, 7 + k) * 2.2;
  const env = Math.pow(Math.max(0, Math.sin(ph * Math.PI)), 0.6) * (0.55 + 0.45 * vnoise(t * 2.1, 11 + k));
  const amp = gate * env * (inBlock >= 0 ? 1 : 0);
  const f0 = (spk ? 3.6 : 2.6) * (1 + 0.08 * Math.sin(t * 2.7 + k));
  const fA = 9 + 7 * vnoise(t * 3.1, 31 + k);
  const fB = 22 + 12 * vnoise(t * 2.3, 41 + k);
  const frame = Math.floor(t * 60);
  for (let b = 0; b < BANDS; b++) {
    const h = b / f0;
    const harm = Math.pow(Math.abs(Math.cos(Math.PI * h)), 8) * Math.exp(-b / 44);
    const form = Math.exp(-((b - fA) ** 2) / 30) + 0.7 * Math.exp(-((b - fB) ** 2) / 60) + 0.25;
    const breath = hash(b, frame) * 0.12 * Math.exp(-b / 30);
    const v = amp * (harm * form * 1.25 + breath) + hash(b * 3 + 1, frame) * 0.05;
    out[b] = Math.min(255, Math.max(0, v * 255));
  }
  return amp;
}

/** Soft procedural static: what the receiver hears with no carrier. */
export function idleSpectrum(t: number, out: Uint8Array): void {
  const frame = Math.floor(t * 30);
  const swell = 0.5 + 0.5 * Math.sin(t * 0.6);
  for (let b = 0; b < BANDS; b++) {
    const slow = vnoise(b * 0.35 + t * 0.8, 5);
    const n = hash(b, frame);
    // An occasional faint "carrier" peak wandering across the band, like a distant beacon.
    const beacon = Math.exp(-((b - 32 - 22 * Math.sin(t * 0.21)) ** 2) / 3) * (0.3 + 0.3 * swell);
    out[b] = Math.min(255, (n * 0.16 + slow * 0.14 + beacon * 0.5) * 255);
  }
}

/** Seeking: loud broadband hiss. */
export function staticBurst(t: number, out: Uint8Array): void {
  const frame = Math.floor(t * 60);
  for (let b = 0; b < BANDS; b++) out[b] = Math.min(255, (0.35 + hash(b, frame) * 0.65) * 255);
}

const smooth = (a: number, b: number, x: number) => {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** "Acquiring signal", u = 0..1: broadband static thins out while a carrier hunts, then locks mid-band. */
export function acquireSpectrum(t: number, u: number, out: Uint8Array): void {
  const frame = Math.floor(t * 60);
  const noise = 1 - smooth(0.3, 0.62, u);
  const lock = smooth(0.48, 0.6, u);
  const c = 32 + (1 - lock) * 26 * Math.sin(t * 7.3);
  const peak = (0.22 + 0.3 * lock) * (1 - 0.4 * smooth(0.75, 1, u));
  for (let b = 0; b < BANDS; b++) {
    const p = Math.exp(-((b - c) ** 2) / (2 + (1 - lock) * 8)) * peak;
    out[b] = Math.min(255, (hash(b, frame) * (0.08 + 0.2 * noise) + p) * 255);
  }
}

/** Folds analyser bins (linear in Hz) into BANDS roughly log-spaced bands, up to maxHz. */
export function createBandMap(binCount: number, sampleRate: number, maxHz = 7600): Int32Array {
  const edges = new Int32Array(BANDS + 1);
  const hzPerBin = sampleRate / 2 / binCount;
  const lo = 80;
  for (let b = 0; b <= BANDS; b++) {
    const hz = lo * Math.pow(maxHz / lo, b / BANDS);
    edges[b] = Math.min(binCount - 1, Math.max(b ? edges[b - 1] + 1 : 1, Math.round(hz / hzPerBin)));
  }
  return edges;
}

export function foldBins(bins: Uint8Array, edges: Int32Array, out: Uint8Array): void {
  for (let b = 0; b < BANDS; b++) {
    let m = 0;
    for (let i = edges[b]; i < Math.max(edges[b] + 1, edges[b + 1]); i++) m = Math.max(m, bins[i]);
    out[b] = m;
  }
}

/** Loudness 0..1 from a band row. */
export function level(row: Uint8Array): number {
  let s = 0;
  for (let b = 0; b < BANDS; b++) s += row[b] * row[b];
  return Math.min(1, Math.sqrt(s / BANDS) / 150);
}
