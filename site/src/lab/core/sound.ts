// Synthesised sound for the core (WebAudio only, no files). Silent until the first user gesture.
// A low hum whose pitch follows the core's state, tiny ticks for token sparks, a resonant tone
// when a satellite locks, a soft falling tone when it fails.

import type { Mode } from './types.ts';
import { load, save } from '../store.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let hum: { oscs: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode; lfo: OscillatorNode; trem: GainNode } | null = null;
let muted = load('muted') === '1';
let lastTick = 0;
let mode: Mode = 'idle';
const listeners = new Set<(m: boolean) => void>();

const HUM: Record<Mode, { f: number; cut: number; g: number; lfo: number }> = {
  idle: { f: 55, cut: 380, g: 0.05, lfo: 0.12 },
  listening: { f: 61.7, cut: 520, g: 0.055, lfo: 0.3 },
  thinking: { f: 82.4, cut: 1100, g: 0.065, lfo: 5.5 },
  answering: { f: 73.4, cut: 760, g: 0.06, lfo: 1.2 },
  answered: { f: 55, cut: 420, g: 0.05, lfo: 0.12 },
  insufficient: { f: 49, cut: 300, g: 0.045, lfo: 0.08 },
  refused: { f: 49, cut: 300, g: 0.045, lfo: 0.08 },
  error: { f: 41.2, cut: 160, g: 0.02, lfo: 0.05 },
};

export const isMuted = () => muted;
export const onMuteChange = (fn: (m: boolean) => void) => listeners.add(fn);

/** Call from a user gesture. */
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.7;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  startHum();
}

export function setMuted(m: boolean) {
  muted = m;
  save('muted', m ? '1' : '0');
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : 0.7, ctx.currentTime, 0.08);
  listeners.forEach((fn) => fn(m));
}

function live(): AudioContext | null {
  return ctx && master && !muted && ctx.state === 'running' ? ctx : null;
}

function startHum() {
  if (!ctx || !master || hum) return;
  const c = ctx;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, c.currentTime);
  gain.gain.linearRampToValueAtTime(HUM[mode].g, c.currentTime + 3);
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 4;
  filter.frequency.value = HUM[mode].cut;
  filter.connect(gain).connect(master);
  const trem = c.createGain();
  trem.gain.value = HUM[mode].g * 0.35;
  const lfo = c.createOscillator();
  lfo.frequency.value = HUM[mode].lfo;
  lfo.connect(trem).connect(gain.gain);
  lfo.start();
  const oscs = [1, 1.004, 2, 3.01].map((r, i) => {
    const o = c.createOscillator();
    o.type = i === 0 ? 'triangle' : 'sine';
    o.frequency.value = HUM[mode].f * r;
    const g = c.createGain();
    g.gain.value = [0.8, 0.6, 0.25, 0.08][i];
    o.connect(g).connect(filter);
    o.start();
    return o;
  });
  hum = { oscs, filter, gain, lfo, trem };
}

export function humMode(m: Mode) {
  mode = m;
  if (!ctx || !hum) return;
  const t = ctx.currentTime;
  const s = HUM[m];
  [1, 1.004, 2, 3.01].forEach((r, i) => hum!.oscs[i].frequency.setTargetAtTime(s.f * r, t, 0.35));
  hum.filter.frequency.setTargetAtTime(s.cut, t, 0.3);
  hum.gain.gain.setTargetAtTime(s.g, t, 0.4);
  hum.lfo.frequency.setTargetAtTime(s.lfo, t, 0.2);
  hum.trem.gain.setTargetAtTime(s.g * 0.35, t, 0.2);
}

function blip(freq: number, peak: number, dur: number, type: OscillatorType = 'sine', at?: number) {
  const c = live();
  if (!c) return;
  const t = at ?? c.currentTime;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(master!);
  const o = c.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(g);
  o.start(t);
  o.stop(t + dur + 0.02);
  return o;
}

/** Token spark: a tiny tick, throttled so fast streams stay a texture rather than a buzz. */
export function sparkTick() {
  const c = live();
  if (!c || c.currentTime - lastTick < 0.045) return;
  lastTick = c.currentTime;
  blip(2600 + Math.random() * 1400, 0.018, 0.03);
}

export function keyTick() {
  blip(1700 + Math.random() * 300, 0.02, 0.025, 'triangle');
}

const LOCK_NOTES = [523.25, 659.25, 783.99, 987.77, 1174.66];

/** Satellite locks: a bell-like resonant chord. n picks the note. */
export function lockTone(n: number) {
  const c = live();
  if (!c) return;
  const f = LOCK_NOTES[(n - 1) % LOCK_NOTES.length];
  [1, 2.01, 3.98].forEach((r, i) => blip(f * r, 0.05 / (i + 1), 1.8 / (i + 1)));
  blip(f / 2, 0.03, 1.2, 'triangle');
}

export function failTone() {
  const c = live();
  if (!c) return;
  const o = blip(392, 0.035, 0.9, 'sine');
  o?.frequency.exponentialRampToValueAtTime(220, c.currentTime + 0.8);
}

export function errorTone() {
  const c = live();
  if (!c) return;
  [0, 0.09].forEach((d) => blip(110, 0.06, 0.08, 'square', c.currentTime + d));
}
