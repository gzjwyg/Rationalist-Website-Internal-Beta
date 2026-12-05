// Pass sounds, synthesised with WebAudio: a soft hum, a foil shimmer on fast tilts, a flip
// whoosh and a chime when the card materialises. Silent until the first gesture; shares the
// mute preference with /lab/ (rw:lab:muted).

import { load, save } from '../store.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let hum: { g: GainNode; f: BiquadFilterNode } | null = null;
let muted = load('muted') === '1';
let lastShimmer = 0;

export const isMuted = () => muted;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.7;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  startHum();
}

export function setMuted(m: boolean) {
  muted = m;
  save('muted', m ? '1' : '0');
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : 0.7, ctx.currentTime, 0.05);
}

const live = () => (ctx && master && ctx.state === 'running' ? ctx : null);

function startHum() {
  const c = live();
  if (!c || hum) return;
  const g = c.createGain();
  g.gain.setValueAtTime(0, c.currentTime);
  g.gain.linearRampToValueAtTime(0.05, c.currentTime + 3);
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 380;
  f.Q.value = 2;
  f.connect(g).connect(master!);
  for (const [fr, type] of [[55, 'sine'], [110.3, 'triangle'], [164.8, 'sine'], [220.6, 'sine']] as const) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = fr;
    const og = c.createGain();
    og.gain.value = fr > 150 ? 0.25 : 0.6;
    o.connect(og).connect(f);
    o.start();
  }
  hum = { g, f };
}

/** Tilt speed → hum brightness, and a shimmer burst on quick moves. */
export function motion(speed: number) {
  const c = live();
  if (!c) return;
  if (hum) hum.f.frequency.setTargetAtTime(380 + Math.min(speed, 6) * 220, c.currentTime, 0.15);
  const now = c.currentTime;
  if (speed > 2.2 && now - lastShimmer > 0.35) {
    lastShimmer = now;
    shimmer(Math.min(1, (speed - 2.2) / 4));
  }
}

function shimmer(amount: number) {
  const c = live()!;
  const t = c.currentTime;
  // Bright partials with random detune, like light skittering across foil.
  for (let i = 0; i < 6; i++) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = 2400 + Math.random() * 3600;
    const g = c.createGain();
    const at = t + i * 0.025;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.018 * (0.5 + amount), at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    o.connect(g).connect(master!);
    o.start(at);
    o.stop(at + 0.4);
  }
}

export function whoosh() {
  const c = live();
  if (!c || !noise) return;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.4;
  f.frequency.setValueAtTime(300, t);
  f.frequency.exponentialRampToValueAtTime(2600, t + 0.22);
  f.frequency.exponentialRampToValueAtTime(500, t + 0.6);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.32, t + 0.12);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
  src.connect(f).connect(g).connect(master!);
  src.start(t);
  src.stop(t + 0.7);
  const o = c.createOscillator();
  o.frequency.setValueAtTime(180, t + 0.3);
  o.frequency.exponentialRampToValueAtTime(90, t + 0.6);
  const og = c.createGain();
  og.gain.setValueAtTime(0, t + 0.3);
  og.gain.linearRampToValueAtTime(0.12, t + 0.33);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  o.connect(og).connect(master!);
  o.start(t + 0.3);
  o.stop(t + 0.75);
}

/** Glassy chime: inharmonic partials with staggered decays. */
export function chime() {
  const c = live();
  if (!c) return;
  const t = c.currentTime;
  [1, 2.76, 5.4, 8.93].forEach((ratio, i) => {
    const o = c.createOscillator();
    o.frequency.value = 880 * ratio;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.08 / (i + 1), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2 / (i + 1));
    o.connect(g).connect(master!);
    o.start(t);
    o.stop(t + 1.3);
  });
}

/** Upgrade ceremony: a rising filtered chord over `dur` seconds, then a low stamp thud. */
export function swell(dur: number) {
  const c = live();
  if (!c || !noise) return;
  const t = c.currentTime;
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 6;
  f.frequency.setValueAtTime(200, t);
  f.frequency.exponentialRampToValueAtTime(4200, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.16, t + dur * 0.9);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 1.6);
  f.connect(g).connect(master!);
  for (const fr of [110, 164.8, 220, 277.2, 329.6]) {
    for (const det of [-6, 6]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = fr;
      o.detune.value = det;
      const og = c.createGain();
      og.gain.value = 0.05;
      o.connect(og).connect(f);
      o.start(t);
      o.stop(t + dur + 1.7);
    }
  }
  // The stamp: a short noise burst and a falling sine.
  const at = t + dur;
  const src = c.createBufferSource();
  src.buffer = noise;
  const nf = c.createBiquadFilter();
  nf.type = 'lowpass';
  nf.frequency.value = 900;
  const ng = c.createGain();
  ng.gain.setValueAtTime(0.5, at);
  ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
  src.connect(nf).connect(ng).connect(master!);
  src.start(at);
  src.stop(at + 0.2);
  const o = c.createOscillator();
  o.frequency.setValueAtTime(140, at);
  o.frequency.exponentialRampToValueAtTime(45, at + 0.35);
  const og = c.createGain();
  og.gain.setValueAtTime(0.4, at);
  og.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
  o.connect(og).connect(master!);
  o.start(at);
  o.stop(at + 0.5);
}
