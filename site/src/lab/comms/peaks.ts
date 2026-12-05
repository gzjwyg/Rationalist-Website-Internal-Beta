// The episode's real loudness envelope: the audio file is fetched and decoded once in the browser
// (OfflineAudioContext at a low sample rate, so long episodes stay cheap), reduced to a compact
// peaks array and cached in sessionStorage. Everything that draws a waveform reads an Envelope,
// which falls back to the synthetic voice model when decoding is impossible.

import type { CommsBlock } from './data.ts';
import { BANDS, level, voiceSpectrum } from './signal.ts';

/** Loudness 0..1 over [t0, t1] seconds (the loudest moment in the span). */
export type Envelope = ((t0: number, t1: number) => number) & { src: 'audio' | 'model' | 'pending' };

export interface Peaks {
  /** Seconds covered by the array. */
  duration: number;
  /** One byte per bin, 0..255. */
  data: Uint8Array;
}

const BINS = 2048;
const RATE = 8000;
/** Larger files are not decoded (memory); the synthetic model stands in. */
const MAX_BYTES = 24 * 1024 * 1024;
const KEY = 'cm-peaks:';

function readCache(url: string): Peaks | null {
  try {
    const raw = sessionStorage.getItem(KEY + url);
    if (!raw) return null;
    const [d, b64] = raw.split('|');
    const bin = atob(b64);
    const data = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
    return Number(d) > 0 && data.length ? { duration: Number(d), data } : null;
  } catch {
    return null;
  }
}

function writeCache(url: string, p: Peaks) {
  try {
    sessionStorage.setItem(KEY + url, `${p.duration}|${btoa(String.fromCharCode(...p.data))}`);
  } catch {
    /* storage full or disabled: decode again next time */
  }
}

/** Peak magnitude per bin across channels, normalised to the 99th percentile. */
function reduce(buf: AudioBuffer): Peaks {
  const n = Math.min(BINS, Math.max(64, Math.floor(buf.duration * 40)));
  const raw = new Float32Array(n);
  const per = buf.length / n;
  for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) {
      let m = raw[i];
      for (let j = Math.floor(i * per), e = Math.floor((i + 1) * per); j < e; j++) {
        const v = d[j] < 0 ? -d[j] : d[j];
        if (v > m) m = v;
      }
      raw[i] = m;
    }
  }
  const ref = [...raw].sort((a, b) => a - b)[Math.floor(n * 0.99)] || 1;
  const data = new Uint8Array(n);
  for (let i = 0; i < n; i++) data[i] = Math.min(255, Math.round(Math.pow(raw[i] / ref, 0.8) * 255));
  return { duration: buf.duration, data };
}

/** Cached peaks, or a fetch + decode. Resolves null when the file is unreachable, too big or undecodable. */
export async function loadPeaks(url: string): Promise<Peaks | null> {
  const hit = readCache(url);
  if (hit) return hit;
  try {
    const OAC = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!OAC) return null;
    const res = await fetch(url);
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) return null;
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) return null;
    const buf = await new OAC(1, 1, RATE).decodeAudioData(bytes);
    const p = reduce(buf);
    writeCache(url, p);
    return p;
  } catch {
    return null;
  }
}

export function peaksEnvelope(p: Peaks): Envelope {
  const n = p.data.length;
  const f = ((t0: number, t1: number) => {
    let a = Math.floor((t0 / p.duration) * n);
    const b = Math.min(n - 1, Math.max(a, Math.ceil((t1 / p.duration) * n) - 1));
    a = Math.max(0, a);
    let m = 0;
    for (let i = a; i <= b; i++) if (p.data[i] > m) m = p.data[i];
    return m / 255;
  }) as Envelope;
  f.src = 'audio';
  return f;
}

/** The deterministic voice model sampled into the same shape (used until or unless peaks exist). */
export function syntheticEnvelope(blocks: CommsBlock[], duration: number): Envelope {
  const step = 0.05;
  const n = Math.ceil(duration / step);
  const data = new Uint8Array(n);
  const row = new Uint8Array(BANDS);
  for (let i = 0; i < n; i++) {
    voiceSpectrum(i * step, blocks, duration, row);
    data[i] = Math.round(level(row) * 255);
  }
  const f = peaksEnvelope({ duration: n * step, data });
  f.src = 'model';
  return f;
}

/** Silence while the audio is still being fetched and decoded. */
export function pendingEnvelope(): Envelope {
  const f = (() => 0) as unknown as Envelope;
  f.src = 'pending';
  return f;
}

/** `count` loudness samples across [t0, t1]: the outline of one transcript packet. */
export function shapeOf(env: Envelope, t0: number, t1: number, count: number): number[] {
  const w = (t1 - t0) / count;
  return Array.from({ length: count }, (_, i) => env(t0 + i * w, t0 + (i + 1) * w));
}
