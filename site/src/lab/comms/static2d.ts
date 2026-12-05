// Static fallback (reduced motion, no WebGL2, ?static=1): the episode as an SVG signal record.
// Bar heights come from the decoded episode's peaks (or the synthetic voice model until/unless
// they exist), coloured by the transcript's speaker; the playhead follows the audio.

import type { CommsEpisode } from './data.ts';
import type { Envelope } from './peaks.ts';
import { speakerIndex, activeBlock } from './signal.ts';
import { clock } from './hud.ts';

const NS = 'http://www.w3.org/2000/svg';
const W = 1000;
const H = 300;
const BARS = 280;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.append(e);
  return e;
}

export function createStaticView(host: HTMLElement, ep: CommsEpisode, duration: number, env: Envelope, onSeek: (t: number) => void) {
  host.hidden = false;
  const s = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '节目信号记录（静态版）' }, host);
  el('line', { x1: 0, y1: H / 2, x2: W, y2: H / 2, class: 'w-axis' }, s);
  const bars = el('g', {}, s);
  const marks = el('g', {}, s);
  const src = el('text', { x: W, y: H + 18, 'text-anchor': 'end', class: 'w-label' }, s);
  function draw(e: Envelope, d: number) {
    bars.textContent = '';
    marks.textContent = '';
    const step = d / BARS;
    for (let i = 0; i < BARS; i++) {
      const t = i * step;
      const v = e(t, t + step);
      const h = 1.5 + v * (H * 0.44);
      el('rect', { x: (i / BARS) * W, y: H / 2 - h, width: (W / BARS) * 0.62, height: h * 2, class: speakerIndex(ep.blocks, activeBlock(ep.blocks, t + step / 2)) ? 'w-b' : 'w-a', opacity: 0.35 + v * 0.65 }, bars);
    }
    ep.blocks.forEach((b, i) => {
      const x = (b.start / d) * W;
      el('line', { x1: x, y1: 20, x2: x, y2: H - 10, class: 'w-mark' }, marks);
      const tx = el('text', { x: x + 4, y: i % 2 ? 30 : 16, class: 'w-label' }, marks);
      tx.textContent = `${String(i + 1).padStart(2, '0')} · ${clock(b.start)} · ${b.speaker}`;
    });
    src.textContent = { audio: 'WAVEFORM · DECODED FROM EPISODE AUDIO', model: 'WAVEFORM · SIGNAL MODEL', pending: 'WAVEFORM · DECODING…' }[e.src];
  }
  draw(env, duration);
  const head = el('line', { x1: 0, y1: 4, x2: 0, y2: H - 4, class: 'w-head' }, s);
  s.addEventListener('click', (e) => {
    const r = s.getBoundingClientRect();
    onSeek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duration);
  });
  s.style.cursor = 'pointer';
  return {
    update(t: number) {
      const x = ((t / duration) * W).toFixed(1);
      head.setAttribute('x1', x);
      head.setAttribute('x2', x);
    },
    setEnvelope(e: Envelope, d: number) {
      duration = d;
      draw(e, d);
    },
  };
}
