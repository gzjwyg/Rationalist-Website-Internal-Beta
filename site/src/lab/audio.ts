// All sound is synthesised with WebAudio: no audio files. Silent until the first user gesture.

import { load, save } from './store.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let analyser: AnalyserNode | null = null;
let wave: Float32Array<ArrayBuffer> | null = null;
let drone: { stop(): void } | null = null;
let muted = load('muted') === '1';
const listeners = new Set<(muted: boolean) => void>();

/** Call from a user gesture (click / key). Creates and resumes the context. */
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    // Master → analyser → speakers: the visuals read the RMS level (see level()).
    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    wave = new Float32Array(analyser.fftSize);
    master.connect(analyser).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

/**
 * A 0..1 pulse for the visuals: the RMS of the master output when sound is playing, otherwise a
 * gentle synthetic heartbeat so everything still breathes with sound off.
 */
let smooth = 0;
export function level(t: number): number {
  const synth = 0.18 + 0.14 * Math.pow(Math.max(0, Math.sin(t * 1.6)), 6) + 0.05 * Math.sin(t * 0.7);
  if (!analyser || !wave || muted || !ctx || ctx.state !== 'running') {
    smooth += (synth - smooth) * 0.1;
    return smooth;
  }
  analyser.getFloatTimeDomainData(wave);
  let sum = 0;
  for (let i = 0; i < wave.length; i++) sum += wave[i] * wave[i];
  const rms = Math.sqrt(sum / wave.length);
  const v = Math.max(synth * 0.6, Math.min(1, rms * 9));
  smooth += (v - smooth) * (v > smooth ? 0.5 : 0.08);
  return smooth;
}

export function isMuted() {
  return muted;
}

export function onMuteChange(fn: (muted: boolean) => void) {
  listeners.add(fn);
}

export function setMuted(m: boolean) {
  muted = m;
  save('muted', m ? '1' : '0');
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : 0.6, ctx.currentTime, 0.05);
  listeners.forEach((fn) => fn(m));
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
  o.frequency.value = freq;
  o.connect(out);
  o.start(start);
  o.stop(start + dur);
  return o;
}

/** Soft high tick for hover and typing. */
export function tick(pitch = 1) {
  const c = ready();
  if (!c) return;
  const g = env(c, 0.05, 0.002, 0.04);
  tone(c, 'sine', 2400 * pitch, g, c.currentTime, 0.06);
}

/** Glassy click: inharmonic partials with fast, staggered decays. */
export function glass() {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  [1, 2.76, 5.4, 8.93].forEach((ratio, i) => {
    const g = env(c, 0.09 / (i + 1), 0.002, 0.5 / (i + 1), t);
    tone(c, 'sine', 1180 * ratio, g, t, 0.6);
  });
}

/** Low swell for the authorisation moment. */
export function swell() {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(120, t);
  f.frequency.exponentialRampToValueAtTime(1800, t + 1.6);
  f.frequency.exponentialRampToValueAtTime(200, t + 3.2);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.22, t + 1.4);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
  f.connect(g).connect(master!);
  [55, 55.4, 82.4, 110.2].forEach((fr) => tone(c, 'sawtooth', fr, f, t, 3.5));
}

/** Very quiet ambient drone; toggled with the sound switch. */
export function startDrone() {
  const c = ready();
  if (!c || drone) return;
  const g = c.createGain();
  g.gain.setValueAtTime(0, c.currentTime);
  g.gain.linearRampToValueAtTime(0.035, c.currentTime + 4);
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 420;
  f.connect(g).connect(master!);
  const lfo = c.createOscillator();
  const lfoGain = c.createGain();
  lfo.frequency.value = 0.07;
  lfoGain.gain.value = 160;
  lfo.connect(lfoGain).connect(f.frequency);
  lfo.start();
  const oscs = [73.4, 73.9, 110, 146.8].map((fr) => {
    const o = c.createOscillator();
    o.type = fr > 100 ? 'sine' : 'triangle';
    o.frequency.value = fr;
    o.connect(f);
    o.start();
    return o;
  });
  drone = {
    stop() {
      g.gain.setTargetAtTime(0, c.currentTime, 0.5);
      setTimeout(() => [...oscs, lfo].forEach((o) => o.stop()), 2000);
    },
  };
}

export function stopDrone() {
  drone?.stop();
  drone = null;
}

/** Warp jump: a rising whoosh (swept band-passed noise over a climbing tone) that peaks at `seconds`. */
export function whoosh(seconds: number) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const len = Math.ceil(c.sampleRate * (seconds + 0.6));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const noise = c.createBufferSource();
  noise.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.4;
  f.frequency.setValueAtTime(180, t);
  f.frequency.exponentialRampToValueAtTime(5200, t + seconds);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.32, t + seconds * 0.92);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.5);
  noise.connect(f).connect(g).connect(master!);
  noise.start(t);
  noise.stop(t + seconds + 0.6);
  const tg = c.createGain();
  tg.gain.setValueAtTime(0.0001, t);
  tg.gain.exponentialRampToValueAtTime(0.06, t + seconds * 0.9);
  tg.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.3);
  tg.connect(master!);
  [1, 1.502].forEach((ratio) => {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70 * ratio, t);
    o.frequency.exponentialRampToValueAtTime(880 * ratio, t + seconds);
    o.connect(tg);
    o.start(t);
    o.stop(t + seconds + 0.4);
  });
}
