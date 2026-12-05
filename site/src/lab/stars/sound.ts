// Synthesised sound for /lab/stars/: wind on the ground, a low pad in space, a rising choir under the
// hold light. Nothing plays until the first user gesture; the mute preference is shared with /lab/.

import { load, save } from '../store.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let verb: ConvolverNode | null = null;
let muted = load('muted') === '1';
let bed: 'ground' | 'space' | null = null;
let wind: { gain: GainNode } | null = null;
let pad: { gain: GainNode } | null = null;
const listeners = new Set<(m: boolean) => void>();

const LEVEL = 0.7;

export function isMuted() {
  return muted;
}
export function onMute(fn: (m: boolean) => void) {
  listeners.add(fn);
}
export function setMuted(m: boolean) {
  muted = m;
  save('muted', m ? '1' : '0');
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : LEVEL, ctx.currentTime, 0.08);
  listeners.forEach((fn) => fn(m));
}
export function unlocked() {
  return !!ctx && ctx.state === 'running';
}

/** Call from a gesture. Creates the context and starts the bed that matches the current phase. */
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = muted ? 0 : LEVEL;
    master.connect(comp);
    verb = ctx.createConvolver();
    verb.buffer = impulse(ctx, 3.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    verb.connect(wet).connect(master);
    const want = bed;
    bed = null;
    if (want) setBed(want);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

export function suspend(s: boolean) {
  if (!ctx) return;
  if (s) void ctx.suspend();
  else void ctx.resume();
}

function impulse(c: AudioContext, secs: number) {
  const len = Math.floor(c.sampleRate * secs);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  return buf;
}

function noise(c: AudioContext, secs = 4) {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * secs), c.sampleRate);
  const d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) {
    b = 0.985 * b + 0.15 * (Math.random() * 2 - 1); // brownish
    d[i] = b;
  }
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  return src;
}

function startWind(c: AudioContext) {
  const gain = c.createGain();
  gain.gain.value = 0;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 340;
  bp.Q.value = 0.7;
  const lfo = c.createOscillator();
  const lfoG = c.createGain();
  lfo.frequency.value = 0.07;
  lfoG.gain.value = 190;
  lfo.connect(lfoG).connect(bp.frequency);
  lfo.start();
  const src = noise(c);
  src.connect(bp).connect(gain).connect(master!);
  src.start();
  const rumble = noise(c, 3);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 110;
  rumble.connect(lp).connect(gain);
  rumble.start();
  return { gain };
}

function startPad(c: AudioContext) {
  const gain = c.createGain();
  gain.gain.value = 0;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 700;
  lp.connect(gain);
  gain.connect(master!);
  gain.connect(verb!);
  [55, 82.4, 110.3, 164.8, 246.9].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = i < 2 ? 'triangle' : 'sine';
    o.frequency.value = f;
    const g = c.createGain();
    g.gain.value = 0.22 / (i + 1);
    const trem = c.createOscillator();
    const tg = c.createGain();
    trem.frequency.value = 0.05 + i * 0.031;
    tg.gain.value = 0.08 / (i + 1);
    trem.connect(tg).connect(g.gain);
    o.connect(g).connect(lp);
    o.start();
    trem.start();
  });
  return { gain };
}

/** 'ground' = wind, 'space' = pad. Crossfades; remembered until audio is unlocked. */
export function setBed(which: 'ground' | 'space') {
  if (bed === which) return;
  bed = which;
  if (!ctx || !master) return;
  const t = ctx.currentTime;
  if (which === 'ground') wind ??= startWind(ctx);
  else pad ??= startPad(ctx);
  wind?.gain.gain.setTargetAtTime(which === 'ground' ? 0.16 : 0, t, which === 'ground' ? 1.2 : 2.0);
  pad?.gain.gain.setTargetAtTime(which === 'space' ? 0.09 : 0, t, 2.2);
}

function ready() {
  return ctx && master && !muted && ctx.state === 'running' ? ctx : null;
}

/** Rising air for the lift-off. */
export function whoosh(secs: number) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const src = noise(c, 2);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.4;
  bp.frequency.setValueAtTime(120, t);
  bp.frequency.exponentialRampToValueAtTime(1400, t + secs * 0.7);
  bp.frequency.exponentialRampToValueAtTime(300, t + secs);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.5, t + secs * 0.55);
  g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  src.connect(bp).connect(g).connect(master!);
  g.connect(verb!);
  src.start(t);
  src.stop(t + secs + 0.1);
}

/** Soft high tick for hover. */
export function tick() {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.04, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  g.connect(master!);
  g.connect(verb!);
  const o = c.createOscillator();
  o.frequency.value = 2637;
  o.connect(g);
  o.start(t);
  o.stop(t + 0.15);
}

/** Bell-like chime for selecting a star; `pitch` follows the chapter. */
export function chime(pitch = 1) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  [1, 2.76, 5.4].forEach((ratio, i) => {
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.08 / (i + 1), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6 / (i + 1));
    g.connect(master!);
    g.connect(verb!);
    const o = c.createOscillator();
    o.frequency.value = 660 * pitch * ratio;
    o.connect(g);
    o.start(t);
    o.stop(t + 1.8);
  });
}

/** A shimmer when the constellation lights up. */
export function shimmer() {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  [880, 1108.7, 1318.5, 1760, 2217.5].forEach((f, i) => {
    const g = c.createGain();
    const at = t + i * 0.11;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.025, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 2.4);
    g.connect(verb!);
    g.connect(master!);
    const o = c.createOscillator();
    o.frequency.value = f;
    o.connect(g);
    o.start(at);
    o.stop(at + 2.5);
  });
}

/**
 * A choir-like chord: detuned saws through "ah" formants. Voices enter from the bottom up as the
 * hold grows, and the whole chord rises a whole tone.
 */
export function choir() {
  const c = ready();
  if (!c) return null;
  const t = c.currentTime;
  const out = c.createGain();
  out.gain.value = 0;
  const formants = [[730, 9, 1], [1090, 11, 0.5], [2440, 14, 0.22]].map(([f, q, g]) => {
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f;
    bp.Q.value = q;
    const gg = c.createGain();
    gg.gain.value = g * 2.2;
    bp.connect(gg).connect(out);
    return bp;
  });
  const body = c.createBiquadFilter();
  body.type = 'lowpass';
  body.frequency.value = 900;
  const bodyG = c.createGain();
  bodyG.gain.value = 0.35;
  body.connect(bodyG).connect(out);
  out.connect(master!);
  out.connect(verb!);
  const notes = [146.83, 220, 293.66, 369.99, 440, 659.25];
  const vib = c.createOscillator();
  vib.frequency.value = 5.1;
  const vibG = c.createGain();
  vibG.gain.value = 0.004;
  vib.connect(vibG);
  vib.start(t);
  const oscs: OscillatorNode[] = [vib];
  const voices: [OscillatorNode, number][] = [];
  const voiceGains = notes.map((f) => {
    const vg = c.createGain();
    vg.gain.value = 0;
    for (const det of [-7, 6]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      const fm = c.createGain();
      fm.gain.value = f;
      vibG.connect(fm).connect(o.frequency);
      o.connect(vg);
      o.start(t);
      oscs.push(o);
      voices.push([o, det]);
    }
    formants.forEach((bp) => vg.connect(bp));
    vg.connect(body);
    return vg;
  });
  let level = 0;
  return {
    set(h: number) {
      if (Math.abs(h - level) < 0.01) return;
      level = h;
      const now = c.currentTime;
      out.gain.setTargetAtTime(0.11 * Math.min(1, h * 1.6), now, 0.25);
      voiceGains.forEach((g, i) => g.gain.setTargetAtTime(Math.min(1, Math.max(0, h * 7 - i)) * 0.16, now, 0.3));
      voices.forEach(([o, det]) => o.detune.setTargetAtTime(det + h * 200, now, 0.6));
    },
    release() {
      const now = c.currentTime;
      out.gain.setTargetAtTime(0, now, 0.5);
      setTimeout(() => oscs.forEach((o) => o.stop()), 3500);
    },
  };
}

/** One soft note of the arrival arpeggio; step k climbs a major pentatonic from A4. */
export function pluck(k: number, level = 1) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const PENTA = [0, 2, 4, 7, 9];
  const semis = 12 * Math.floor(k / 5) + PENTA[k % 5];
  const f = 440 * Math.pow(2, Math.min(semis, 30) / 12);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.045 * level, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
  g.connect(master!);
  g.connect(verb!);
  for (const [ratio, type] of [[1, 'sine'], [2, 'triangle']] as const) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = f * ratio;
    const og = c.createGain();
    og.gain.value = ratio === 1 ? 1 : 0.25;
    o.connect(og).connect(g);
    o.start(t);
    o.stop(t + 1.5);
  }
}

/** The hyperspace stop: a soft low thump with a breath of air. */
export function whoomp() {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(38, t + 0.5);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.42, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
  o.connect(g).connect(master!);
  g.connect(verb!);
  o.start(t);
  o.stop(t + 1.2);
  const src = noise(c, 1.5);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1800, t);
  lp.frequency.exponentialRampToValueAtTime(120, t + 0.9);
  const ng = c.createGain();
  ng.gain.setValueAtTime(0.3, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
  src.connect(lp).connect(ng).connect(master!);
  ng.connect(verb!);
  src.start(t);
  src.stop(t + 1.1);
}
