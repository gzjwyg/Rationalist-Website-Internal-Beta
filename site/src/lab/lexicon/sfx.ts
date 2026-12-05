// Synthesised calibration-lab sounds: precise clicks, a soft servo whirr, laser sweep, rejection,
// shatter and a clean confirmation tone. Silent until the first gesture; mute is remembered.

import { load, save } from '../store.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let muted = load('lexicon-muted') === '1';
const VOL = 0.5;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : VOL;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

export const isMuted = () => muted;

export function setMuted(m: boolean) {
  muted = m;
  save('lexicon-muted', m ? '1' : '0');
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : VOL, ctx.currentTime, 0.04);
}

function ready() {
  return ctx && master && !muted && ctx.state === 'running' ? ctx : null;
}

function gain(c: AudioContext, peak: number, a: number, d: number, at = c.currentTime) {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(peak, at + a);
  g.gain.exponentialRampToValueAtTime(0.0001, at + a + d);
  g.connect(master!);
  return g;
}

function noiseBurst(c: AudioContext, type: BiquadFilterType, freq: number, q: number, out: AudioNode, at: number, dur: number) {
  const s = c.createBufferSource();
  s.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  s.connect(f).connect(out);
  s.start(at, Math.random() * 0.5, dur);
}

function osc(c: AudioContext, type: OscillatorType, f0: number, f1: number, out: AudioNode, at: number, dur: number) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, at + dur);
  o.connect(out);
  o.start(at);
  o.stop(at + dur + 0.05);
}

/** A precise relay click. */
export function click(pitch = 1) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  noiseBurst(c, 'bandpass', 4200 * pitch, 6, gain(c, 0.5, 0.001, 0.025, t), t, 0.04);
  osc(c, 'sine', 2400 * pitch, 1800 * pitch, gain(c, 0.12, 0.001, 0.03, t), t, 0.04);
}

/** Servo whirr while the camera travels. */
export function whirr(seconds = 1.2) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.07, t + 0.15);
  g.gain.setValueAtTime(0.07, t + seconds * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 900;
  f.Q.value = 4;
  g.connect(master!);
  f.connect(g);
  const o = c.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(70, t);
  o.frequency.linearRampToValueAtTime(140, t + seconds * 0.5);
  o.frequency.linearRampToValueAtTime(90, t + seconds);
  o.connect(f);
  o.start(t);
  o.stop(t + seconds + 0.05);
  click(1.3);
}

/** The laser measuring sweep. */
export function laser() {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  osc(c, 'sine', 3200, 5200, gain(c, 0.05, 0.02, 0.9, t), t, 0.95);
  osc(c, 'square', 60, 60, gain(c, 0.015, 0.02, 0.8, t), t, 0.85);
}

/** Two dry low buzzes: rejected. */
export function reject() {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  for (const d of [0, 0.14]) osc(c, 'square', 150, 140, gain(c, 0.08, 0.004, 0.09, t + d), t + d, 0.1);
}

/** The slab breaking into grains. */
export function shatter() {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  noiseBurst(c, 'highpass', 2500, 0.7, gain(c, 0.35, 0.005, 0.6, t), t, 0.7);
  for (let i = 0; i < 9; i++) {
    const at = t + 0.03 + Math.random() * 0.4;
    osc(c, 'sine', 3000 + Math.random() * 4000, 2000, gain(c, 0.04, 0.001, 0.05, at), at, 0.06);
  }
}

/** A clean, soft confirmation dyad. */
export function confirm() {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  osc(c, 'sine', 880, 880, gain(c, 0.12, 0.01, 1.1, t), t, 1.2);
  osc(c, 'sine', 1318.5, 1318.5, gain(c, 0.08, 0.01, 1.3, t + 0.09), t + 0.09, 1.4);
}
