// 2D fallback (no WebGL2, reduced motion, or ?static=1): an SVG elevation of the helix beside
// a column of glass cards carrying the same information and links as the 3D view.

import type { ArchiveItem } from './data.ts';
import { KIND_LABEL, STATUS_LABEL } from './data.ts';
import type { ArchiveView } from './shared.ts';
import { DTHETA, SLOTS, homeSlots } from './shared.ts';

const NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function helixSvg(items: ArchiveItem[]): SVGSVGElement {
  const W = 320, H = 940, cx = 160, base = 880, rise = 13.2, R = 100;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ar-s-helix', 'aria-hidden': 'true' });
  const defs = el('defs', {});
  defs.innerHTML =
    '<linearGradient id="ar-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset=".45" stop-color="#fff"/></linearGradient>' +
    '<mask id="ar-top"><rect width="100%" height="100%" fill="url(#ar-fade)"/></mask>' +
    '<radialGradient id="ar-pool" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#8fc8e8" stop-opacity=".22"/><stop offset="1" stop-color="#8fc8e8" stop-opacity="0"/></radialGradient>';
  svg.append(defs);
  svg.append(el('ellipse', { cx, cy: base + 8, rx: 150, ry: 26, fill: 'url(#ar-pool)' }));
  for (let r = 1; r <= 4; r++) svg.append(el('ellipse', { cx, cy: base + 8, rx: 40 * r, ry: 7 * r, class: 'ar-s-ring' }));
  svg.append(el('line', { x1: cx, y1: 40, x2: cx, y2: base + 8, class: 'ar-s-spine' }));

  const real = new Map(homeSlots(items).map((k, i) => [items[i].strand * SLOTS + k, i]));
  const slabs: { z: number; g: SVGGElement }[] = [];
  for (let s = 0; s < SLOTS * 2; s++) {
    const st = s >= SLOTS ? 1 : 0, k = s % SLOTS;
    const a = k * DTHETA + st * Math.PI + 0.35;
    const x = cx + Math.sin(a) * R, y = base - k * rise - 10, z = Math.cos(a);
    const hw = 30 * Math.max(0.1, Math.abs(Math.cos(a))) * (0.85 + 0.15 * z);
    const it = real.get(s);
    const g = el('g', { class: 'ar-s-slab' + (it !== undefined ? ' is-real' : ''), opacity: (0.35 + 0.65 * (z + 1) / 2).toFixed(2) });
    g.append(el('rect', { x: (x - hw).toFixed(1), y: (y - 9).toFixed(1), width: (hw * 2).toFixed(1), height: 18 }));
    if (it !== undefined && z > -0.2) {
      const t = el('text', { x: (x + hw + 8).toFixed(1), y: (y + 4).toFixed(1) });
      t.textContent = items[it].code;
      g.append(t);
    }
    slabs.push({ z, g });
  }
  const body = el('g', { mask: 'url(#ar-top)' });
  slabs.sort((a, b) => a.z - b.z).forEach((s) => body.append(s.g));
  svg.append(body);
  return svg;
}

export function createStatic(host: HTMLElement, items: ArchiveItem[]): ArchiveView {
  host.hidden = false;
  const list = document.createElement('ol');
  list.className = 'ar-s-list';
  const cards = items.map((it) => {
    const li = document.createElement('li');
    li.className = 'ar-s-card';
    li.dataset.id = it.id;
    li.dataset.status = it.status;
    li.innerHTML = `
      <p class="ar-s-head"><b></b><span></span><i></i></p>
      <h2></h2><p class="ar-s-en"></p>
      <p class="ar-s-meta"></p>
      <p class="ar-s-sum"></p>
      <a class="ui-btn is-primary ar-go"><span>进入阅读</span> <em>ENTER →</em></a>`;
    const q = (s: string) => li.querySelector(s)!;
    q('.ar-s-head b').textContent = it.code;
    q('.ar-s-head span').textContent = KIND_LABEL[it.kind];
    q('.ar-s-head i').textContent = STATUS_LABEL[it.status];
    q('h2').textContent = it.title;
    q('.ar-s-en').textContent = it.titleEn;
    q('.ar-s-meta').textContent = [it.author, it.series, ...it.topics.map((t) => '# ' + t), it.kind === 'episode' && it.duration ? `时长 ${it.duration}` : `约 ${it.minutes} 分钟`].filter(Boolean).join(' · ');
    q('.ar-s-sum').textContent = it.summary || it.first;
    (q('.ar-go') as HTMLAnchorElement).href = it.url;
    list.append(li);
    return li;
  });
  const wrap = document.createElement('div');
  wrap.className = 'ar-s-wrap';
  wrap.append(helixSvg(items), list);
  host.replaceChildren(wrap);

  let current = -1;
  const mark = (i: number) => {
    current = i;
    cards.forEach((c, j) => c.classList.toggle('is-on', j === i));
    cards[i]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const idx = (id: string) => items.findIndex((it) => it.id === id);

  return {
    focus: (id) => mark(idx(id)),
    open: (id) => mark(idx(id)),
    close: () => mark(-1),
    filter(ids) {
      cards.forEach((c) => c.classList.toggle('is-dim', !!ids && !ids.has(c.dataset.id!)));
      if (ids) {
        // Matching cards move to the top, as the slabs move to the front strand in 3D.
        const order = [...cards].sort((a, b) => Number(!ids.has(a.dataset.id!)) - Number(!ids.has(b.dataset.id!)));
        list.append(...order);
      } else list.append(...cards);
    },
    step(d) {
      mark(Math.max(0, Math.min(items.length - 1, current + d)));
    },
    turn() {},
    hover: (id) => mark(id ? idx(id) : -1),
  };
}
