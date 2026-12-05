// WebAudio for /lab/comms/: the episode's analyser chain plus synthesised receiver sounds.
// Adapted from ../audio.ts (which keeps its context private). Silent until the first gesture.

import { load, save } from '../store.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let bed: { gain: GainNode } | null = null;
let muted = load('comms-muted') === '1';
const FX = 0.55;

export function audioContext(): AudioContext | null {
  return ctx;
}

/** Call from a user gesture. Creates and resumes the context. */
export function unlock(): AudioContext | null {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : FX;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export const isMuted = () => muted;

export function setMuted(m: boolean) {
  muted = m;
  save('comms-muted', m ? '1' : '0');
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : FX, ctx.currentTime, 0.05);
}

/** Routes the episode through an analyser. The episode itself is not affected by the FX mute. */
export function connectEpisode(el: HTMLMediaElement): AnalyserNode | null {
  const c = unlock();
  if (!c) return null;
  const src = c.createMediaElementSource(el);
  const an = c.createAnalyser();
  an.fftSize = 1024;
  an.smoothingTimeConstant = 0.6;
  src.connect(an);
  an.connect(c.destination);
  return an;
}

function ready(): AudioContext | null {
  return ctx && master && !muted && ctx.state === 'running' ? ctx : null;
}

function env(c: AudioContext, peak: number, attack: number, decay: number, at = c.currentTime): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  g.connect(master!);
  return g;
}

function tone(c: AudioContext, type: OscillatorType, freq: number, out: AudioNode, start: number, dur: number) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, start);
  o.connect(out);
  o.start(start);
  o.stop(start + dur);
  return o;
}

function noiseSrc(c: AudioContext, out: AudioNode, start: number, dur: number) {
  const s = c.createBufferSource();
  s.buffer = noise;
  s.loop = true;
  s.loopStart = Math.random();
  s.connect(out);
  s.start(start, Math.random());
  s.stop(start + dur);
  return s;
}

/** Short dry tick for buttons and markers. */
export function tick(pitch = 1) {
  const c = ready();
  if (!c) return;
  tone(c, 'square', 1800 * pitch, env(c, 0.025, 0.001, 0.03), c.currentTime, 0.05);
}

/** Retuning: band-passed hiss sweeping through the dial with a heterodyne whistle on top. */
export function tuning(dir: 1 | -1, seconds = 0.75) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 3;
  const [a, b] = dir > 0 ? [400, 3800] : [3800, 400];
  f.frequency.setValueAtTime(a, t);
  f.frequency.exponentialRampToValueAtTime(b, t + seconds);
  const g = env(c, 0.32, 0.03, seconds);
  f.connect(g);
  noiseSrc(c, f, t, seconds + 0.1);
  const w = env(c, 0.035, 0.05, seconds * 0.9);
  const o = tone(c, 'sine', dir > 0 ? 900 : 2600, w, t, seconds + 0.1);
  o.frequency.exponentialRampToValueAtTime(dir > 0 ? 2600 : 700, t + seconds);
}

/** Packet arrival: a bright two-note blip, lower for speaker A, higher for B. */
export function packet(speaker: number) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const base = speaker ? 1320 : 880;
  [0, 0.07].forEach((d, i) => tone(c, 'sine', base * (i ? 1.5 : 1), env(c, 0.06, 0.002, 0.22, t + d), t + d, 0.3));
  const f = c.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 3000;
  f.connect(env(c, 0.05, 0.001, 0.12, t));
  noiseSrc(c, f, t, 0.15);
}

/** Character tick while a line decodes. */
export function decodeTick(i: number) {
  const c = ready();
  if (!c) return;
  tone(c, 'triangle', 2200 + (i % 5) * 140, env(c, 0.012, 0.001, 0.02), c.currentTime, 0.03);
}

/** Very quiet deep-space hiss bed while nothing is playing. */
export function setBed(on: boolean) {
  const c = ctx && master && ctx.state === 'running' ? ctx : null;
  if (!c) return;
  if (!bed) {
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1400;
    f.Q.value = 0.6;
    const g = c.createGain();
    g.gain.value = 0;
    f.connect(g).connect(master!);
    const s = c.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.connect(f);
    s.start();
    const lfo = c.createOscillator();
    const lg = c.createGain();
    lfo.frequency.value = 0.11;
    lg.gain.value = 500;
    lfo.connect(lg).connect(f.frequency);
    lfo.start();
    bed = { gain: g };
  }
  bed.gain.gain.setTargetAtTime(on ? 0.03 : 0, c.currentTime, 0.6);
}
