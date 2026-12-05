// 2D fallback (no WebGL2, reduced motion, or ?static=1): an SVG constellation over CSS contours.

import type { LabData, View } from './types.ts';
import { DOMAIN_LABEL } from './types.ts';

const NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export function createStatic(host: HTMLElement, data: LabData, onSelect: (i: number | null) => void): View {
  host.hidden = false;
  const terms = data.nodes.map((n, i) => (n.kind === 'term' ? i : -1)).filter((i) => i >= 0);
  const portrait = innerWidth < innerHeight;
  // Top-down projection (x, z); rotate a quarter turn on phones so the clusters fill the height.
  const xy = (i: number): [number, number] => {
    const x = data.pos[i * 3], z = data.pos[i * 3 + 2];
    return portrait ? [z, -x] : [x, z];
  };
  const pts = terms.map(xy);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const pad = 14;
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad;
  const w = Math.max(...xs) + pad - minX, h = Math.max(...ys) + pad - minY;
  const svg = el('svg', { viewBox: `${minX} ${minY} ${w} ${h}`, class: 'lab-static-svg', role: 'img', 'aria-label': '概念星图（静态版）' });

  const lines = el('g', { class: 's-links' });
  for (let k = 0; k < data.links.length; k += 3) {
    const a = data.links[k], b = data.links[k + 1];
    if (data.nodes[a].kind !== 'term' || data.nodes[b].kind !== 'term') continue;
    const [x1, y1] = xy(a), [x2, y2] = xy(b);
    lines.append(el('line', { x1, y1, x2, y2, class: data.links[k + 2] === 0 ? 'is-see' : '', 'data-a': a, 'data-b': b }));
  }
  svg.append(lines);

  const domains = new Map<string, [number, number, number]>();
  const nodes = el('g', { class: 's-nodes' });
  const groups = new Map<number, SVGGElement>();
  for (const i of terms) {
    const n = data.nodes[i];
    const [x, y] = xy(i);
    const g = el('g', { class: 's-node', 'data-i': i, 'data-domain': n.domain, transform: `translate(${x} ${y})`, tabindex: 0, role: 'button', 'aria-label': `${n.zh} ${n.en}` });
    g.append(el('circle', { r: 0.6 }), el('circle', { r: 2.4, class: 's-hit' }));
    const t = el('text', { x: 1.1, y: 0.45 });
    t.textContent = n.zh;
    g.append(t);
    nodes.append(g);
    groups.set(i, g);
    const d = domains.get(n.domain) ?? [0, 0, 0];
    domains.set(n.domain, [d[0] + x, d[1] + y, d[2] + 1]);
  }
  for (const [d, [x, y, c]] of domains) {
    const t = el('text', { x: x / c, y: y / c - 12, class: 's-domain', 'text-anchor': 'middle' });
    t.textContent = DOMAIN_LABEL[d] ?? d;
    svg.append(t);
  }
  svg.append(nodes);
  host.replaceChildren(svg);

  // Labels never overlap: the most important concepts place first (right of the node, else left);
  // a label with no room stays quiet until its node is hovered, focused or selected.
  const fs = parseFloat(getComputedStyle(nodes.querySelector('text')!).fontSize) || 1.25;
  const boxes: number[][] = [];
  const free = (b: number[]) => !boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
  for (const t of svg.querySelectorAll<SVGTextElement>('.s-domain')) {
    const x = Number(t.getAttribute('x')), y = Number(t.getAttribute('y')), hw = (t.textContent!.length * fs * 0.62) / 2;
    boxes.push([x - hw, y - fs, x + hw, y + fs * 0.4]);
  }
  for (const i of terms) {
    const [x, y] = xy(i);
    boxes.push([x - 0.7, y - 0.7, x + 0.7, y + 0.7]);
  }
  for (const i of [...terms].sort((a, b) => data.nodes[b].imp - data.nodes[a].imp)) {
    const [x, y] = xy(i);
    const t = groups.get(i)!.querySelector('text')!;
    const w = data.nodes[i].zh.length * fs * 1.04, top = y - fs * 0.62, bottom = y + fs * 0.42;
    const right = [x + 1, top, x + 1.1 + w, bottom], left = [x - 1.1 - w, top, x - 1, bottom];
    if (free(right)) boxes.push(right);
    else if (free(left)) {
      boxes.push(left);
      t.setAttribute('x', '-1.1');
      t.setAttribute('text-anchor', 'end');
    } else groups.get(i)!.classList.add('is-quiet');
  }

  let selected: number | null = null;
  const select = (i: number | null) => {
    selected = i;
    groups.forEach((g, j) => g.classList.toggle('is-on', j === i));
    lines.querySelectorAll('line').forEach((l) => l.classList.toggle('is-hot', i !== null && (l.dataset.a === String(i) || l.dataset.b === String(i))));
    onSelect(i);
  };
  nodes.addEventListener('click', (e) => {
    const g = (e.target as Element).closest<SVGGElement>('.s-node');
    if (g) select(Number(g.dataset.i));
  });
  nodes.addEventListener('keydown', (e) => {
    const g = (e.target as Element).closest<SVGGElement>('.s-node');
    if (g && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      select(Number(g.dataset.i));
    }
  });
  const index = new Map(data.nodes.map((n, i) => [n.id, i]));

  return {
    flyTo(id) {
      const i = index.get(id);
      if (i !== undefined) select(i);
    },
    filter(ids) {
      groups.forEach((g, i) => g.classList.toggle('is-dim', !!ids && !ids.has(data.nodes[i].id)));
    },
    clearSelection() {
      if (selected !== null) select(null);
    },
  };
}
