// Synthesised sound for /lab/routes/: board flaps, an arrival chime, a rail hum while riding and a
// transfer sweep. Silent until the first gesture; the mute flag is shared with the rest of /lab/.

import { load, save } from '../store.ts';

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let muted = load('muted') === '1';
let hum: { gain: GainNode; filter: BiquadFilterNode } | null = null;
let noise: AudioBuffer | null = null;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.55;
    out.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

export const isMuted = () => muted;

export function setMuted(m: boolean) {
  muted = m;
  save('muted', m ? '1' : '0');
  if (ctx && out) out.gain.setTargetAtTime(m ? 0 : 0.55, ctx.currentTime, 0.05);
}

const live = () => (ctx && out && !muted && ctx.state === 'running' ? ctx : null);

function noiseBurst(c: AudioContext, at: number, freq: number, q: number, peak: number, dur: number) {
  const src = c.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(peak, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(out!);
  src.start(at, Math.random() * 0.5, dur + 0.02);
}

/** One split-flap leaf: a short, dry, slightly random click. */
let lastFlap = 0;
export function flap() {
  const c = live();
  if (!c || c.currentTime - lastFlap < 0.028) return;
  lastFlap = c.currentTime;
  noiseBurst(c, c.currentTime, 2600 + Math.random() * 1800, 6, 0.09, 0.025);
  noiseBurst(c, c.currentTime + 0.008, 900, 3, 0.04, 0.02);
}

/** Gate hover: a soft glassy tick. */
export function tick(pitch = 1) {
  const c = live();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.value = 1900 * pitch;
  g.gain.setValueAtTime(0.05, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.06);
  o.connect(g).connect(out!);
  o.start();
  o.stop(c.currentTime + 0.08);
}

/** Arrival chime: three bell tones (a rising sixth, then home), inharmonic partials. */
export function chime() {
  const c = live();
  if (!c) return;
  const t = c.currentTime;
  [659.3, 1046.5, 784].forEach((f, i) => {
    const at = t + i * 0.16;
    [1, 2.01, 3.9].forEach((r, k) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'sine';
      o.frequency.value = f * r;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.11 / (k * 2 + 1), at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 1.4 / (k + 1));
      o.connect(g).connect(out!);
      o.start(at);
      o.stop(at + 1.5);
    });
  });
}

/** Rail hum: filtered noise plus a low two-tone drone, loud while gliding, faint at a platform. */
export function setHum(level: number) {
  const c = live();
  if (!c) return;
  if (!hum) {
    const gain = c.createGain();
    gain.gain.value = 0;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 300;
    filter.connect(gain).connect(out!);
    const src = c.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const ng = c.createGain();
    ng.gain.value = 0.5;
    src.connect(ng).connect(filter);
    src.start();
    [55, 82.6].forEach((f) => {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const og = c.createGain();
      og.gain.value = 0.18;
      o.connect(og).connect(filter);
      o.start();
    });
    hum = { gain, filter };
  }
  hum.gain.gain.setTargetAtTime(0.12 * level, c.currentTime, 0.25);
  hum.filter.frequency.setTargetAtTime(160 + 900 * level, c.currentTime, 0.3);
}

/** Transfer: a quick upward sweep. */
export function sweep() {
  const c = live();
  if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(220, t);
  o.frequency.exponentialRampToValueAtTime(1320, t + 0.5);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.08, t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  o.connect(g).connect(out!);
  o.start(t);
  o.stop(t + 0.75);
  noiseBurst(c, t, 1800, 0.8, 0.08, 0.6);
}
