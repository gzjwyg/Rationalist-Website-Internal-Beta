// Synthesised sound for /lab/galaxy/: a deep drone, colonisation chimes and UI ticks.
// Silent until the first user gesture; the mute preference is shared with the other lab pages.

import { load, save } from '../store.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let drone: GainNode | null = null;
let muted = load('muted') === '1';
let lastChime = 0;
const listeners = new Set<() => void>();

export const unlocked = () => !!ctx && ctx.state === 'running';
export const isMuted = () => muted;
export const onMute = (fn: () => void) => listeners.add(fn);

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.7;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume().then(startDrone);
  else startDrone();
}

export function setMuted(m: boolean) {
  muted = m;
  save('muted', m ? '1' : '0');
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : 0.7, ctx.currentTime, 0.08);
  listeners.forEach((fn) => fn());
}

function live(): AudioContext | null {
  return ctx && master && !muted && ctx.state === 'running' ? ctx : null;
}

/** Two detuned low voices through a slowly breathing low-pass. */
function startDrone() {
  if (!ctx || !master || drone) return;
  const c = ctx;
  drone = c.createGain();
  drone.gain.setValueAtTime(0, c.currentTime);
  drone.gain.linearRampToValueAtTime(0.11, c.currentTime + 5);
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 240;
  f.Q.value = 3;
  f.connect(drone).connect(master);
  const lfo = c.createOscillator();
  const lg = c.createGain();
  lfo.frequency.value = 0.05;
  lg.gain.value = 110;
  lfo.connect(lg).connect(f.frequency);
  lfo.start();
  for (const [fr, type, g] of [[36.7, 'sawtooth', 0.5], [36.95, 'sawtooth', 0.5], [55.1, 'triangle', 0.6], [73.4, 'sine', 0.3]] as const) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = fr;
    const og = c.createGain();
    og.gain.value = g;
    o.connect(og).connect(f);
    o.start();
  }
}

function env(c: AudioContext, peak: number, a: number, d: number, t: number) {
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  g.connect(master!);
  return g;
}

// A pentatonic scale per faction, so each civilisation has its own voice.
const SCALE = [0, 2, 4, 7, 9, 12, 14];
const ROOT = [392, 293.7, 329.6, 440, 349.2, 261.6, 415.3, 370];

/** Bell-like chime for a colonisation; `faction` picks the root, `n` the scale step. */
export function chime(faction: number, n: number) {
  const c = live();
  if (!c) return;
  const now = performance.now();
  if (now - lastChime < 70) return;
  lastChime = now;
  const t = c.currentTime;
  const f = ROOT[Math.max(0, faction) % ROOT.length] * Math.pow(2, SCALE[n % SCALE.length] / 12);
  [1, 2.01, 3.98, 5.43].forEach((ratio, i) => {
    const g = env(c, 0.06 / (i + 1), 0.004, 1.6 / (i + 1), t);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f * ratio;
    o.connect(g);
    o.start(t);
    o.stop(t + 2);
  });
}

/** Short soft tick for UI. */
export function tick(pitch = 1) {
  const c = live();
  if (!c) return;
  const t = c.currentTime;
  const g = env(c, 0.045, 0.002, 0.05, t);
  const o = c.createOscillator();
  o.type = 'triangle';
  o.frequency.value = 1900 * pitch;
  o.connect(g);
  o.start(t);
  o.stop(t + 0.08);
}

/** Low whoosh for flights between zoom levels. */
export function whoosh(down: boolean) {
  const c = live();
  if (!c) return;
  const t = c.currentTime;
  const len = 1.1;
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * len), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(down ? 900 : 200, t);
  f.frequency.exponentialRampToValueAtTime(down ? 160 : 1000, t + len);
  src.connect(f).connect(env(c, 0.09, 0.3, 0.8, t));
  src.start(t);
}
