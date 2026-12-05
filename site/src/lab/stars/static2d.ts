// The 2D fallback (reduced motion, no WebGL2, ?static=1): a still night sky on a canvas and the
// chapter spiral as real SVG links, with the same information as the 3D view.

import { rng } from './catalogue.ts';
import type { Layout } from './layout.ts';
import { chLabel } from './progress.ts';
import type { ChapterStar } from './types.ts';

const SVG = 'http://www.w3.org/2000/svg';

export function drawStatic(host: HTMLElement, layout: Layout, stars: ChapterStar[], onPick: (i: number) => void) {
  host.hidden = false;
  const canvas = document.createElement('canvas');
  canvas.className = 'st-static-sky';
  host.append(canvas);
  const W = host.clientWidth, H = host.clientHeight;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const c = canvas.getContext('2d')!;
  c.scale(dpr, dpr);
  const rand = rng(7);
  const bg = c.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#020308');
  bg.addColorStop(1, '#060914');
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);
  // Milky Way: a diagonal band of soft blobs, darkened along a rift.
  const band = (t: number) => [W * (-0.1 + 1.2 * t), H * (0.95 - 0.9 * t) + Math.sin(t * 5) * H * 0.04] as const;
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 900; i++) {
    const t = rand();
    const [x, y] = band(t);
    const off = (rand() - 0.5) * (rand() < 0.5 ? 0.12 : 0.3) * Math.min(W, H);
    const r = (10 + rand() * 50) * Math.min(W, H) / 900;
    const g = c.createRadialGradient(x + off * 0.6, y + off, 0, x + off * 0.6, y + off, r);
    const warm = Math.exp(-((t - 0.45) ** 2) / 0.02);
    g.addColorStop(0, `rgba(${170 + 70 * warm},${180 + 30 * warm},${230 - 60 * warm},0.07)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(x + off * 0.6 - r, y + off - r, r * 2, r * 2);
  }
  // Dust: soft dark patches hugging the band's spine.
  c.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 160; i++) {
    const t = 0.12 + rand() * 0.7;
    const [x, y] = band(t);
    const r = (8 + rand() * 26) * Math.min(W, H) / 900;
    const g = c.createRadialGradient(x, y + (rand() - 0.5) * r, 0, x, y, r);
    g.addColorStop(0, 'rgba(3,4,9,0.35)');
    g.addColorStop(1, 'rgba(3,4,9,0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r * 1.5, r * 2, r * 3);
  }
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 2600; i++) {
    const m = Math.pow(rand(), 3);
    const x = rand() * W, y = rand() * H;
    c.fillStyle = `rgba(${220 + rand() * 35},${225 + rand() * 30},255,${0.15 + m * 0.85})`;
    c.beginPath();
    c.arc(x, y, 0.4 + m * 1.4, 0, Math.PI * 2);
    c.fill();
  }

  // Constellation as SVG with links.
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'st-static-map');
  svg.setAttribute('viewBox', `${-W / 2} ${-H / 2} ${W} ${H}`);
  const scale = Math.min(W / 1.45, H / 1.05) * (W < H ? 1.1 : 1);
  const at = (x: number, y: number) => [x * scale, -y * scale + (W < H ? 0 : H * 0.02)];
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M' + layout.path.map((p) => at(p.x, p.y).map((v) => v.toFixed(1)).join(' ')).join('L'));
  path.setAttribute('class', 'st-s-path');
  svg.append(path);
  const read = layout.path.filter((p) => stars[Math.floor(p.s)]?.state === 2 && stars[Math.min(stars.length - 1, Math.floor(p.s) + 1)]?.state === 2);
  if (read.length > 1) {
    const lit = document.createElementNS(SVG, 'path');
    lit.setAttribute('d', 'M' + read.map((p) => at(p.x, p.y).map((v) => v.toFixed(1)).join(' ')).join('L'));
    lit.setAttribute('class', 'st-s-lit');
    svg.append(lit);
  }
  stars.forEach((s, i) => {
    const [x, y] = at(...layout.pts[i]);
    const g = document.createElementNS(SVG, s.url ? 'a' : 'g');
    if (s.url) g.setAttribute('href', s.url);
    g.setAttribute('class', `st-s-star is-${['locked', 'open', 'read', 'next'][s.state]}`);
    const t = document.createElementNS(SVG, 'title');
    t.textContent = chLabel(s.n) + (s.title && s.state >= 1 ? ' ' + s.title : '');
    const dot = document.createElementNS(SVG, 'circle');
    dot.setAttribute('cx', x.toFixed(1));
    dot.setAttribute('cy', y.toFixed(1));
    dot.setAttribute('r', String([1.5, 2.4, 2.8, 3][s.state]));
    g.append(t, dot);
    if (s.state === 3) {
      const ring = document.createElementNS(SVG, 'circle');
      ring.setAttribute('cx', x.toFixed(1));
      ring.setAttribute('cy', y.toFixed(1));
      ring.setAttribute('r', '9');
      ring.setAttribute('class', 'st-s-ring');
      g.append(ring);
    }
    g.addEventListener('click', (e) => {
      e.preventDefault();
      onPick(i);
    });
    svg.append(g);
  });
  host.append(svg);
  return {
    /** Screen position (CSS px) of chapter i, for labels and the card. */
    at(i: number): [number, number] {
      const [x, y] = at(...layout.pts[i]);
      const r = svg.getBoundingClientRect();
      const k = Math.min(r.width / W, r.height / H);
      return [r.left + r.width / 2 + x * k, r.top + r.height / 2 + y * k];
    },
  };
}
