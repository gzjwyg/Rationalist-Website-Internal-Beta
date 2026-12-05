// The 2D fallback: the same automatic layout drawn as an SVG transit map. Every station is a real
// link (Tab / Enter), every line can be highlighted from its gate, and nothing moves.

import type { RoutesData } from './data.ts';
import { HUB, type Layout, pointAt } from './layout.ts';
import { labelPrio, placeLabels, textW, type LabelIn } from './labels.ts';

const U = 46; // px per grid unit
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function renderStatic(host: HTMLElement, data: RoutesData, layout: Layout, visited: Set<string>) {
  const { box } = layout;
  const byId = new Map(data.stations.map((s) => [s.id, s]));
  const paths = layout.lines
    .map((l, li) => {
      const d = 'M' + l.dense.map((p) => `${(p.x * U).toFixed(1)} ${(p.y * U).toFixed(1)}`).join('L');
      const c = data.lines[li].color;
      return `<g class="s-line" data-li="${li}" style="--c:${c}"><path class="s-glow" d="${d}"/><path class="s-track" d="${d}"/></g>`;
    })
    .join('');

  // Labels: placed greedily around their stations, clear of tracks, glyphs and each other.
  const kindText = (id: string) => {
    const st = byId.get(id)!;
    return `${st.outside ? '⇗ 站外线路 · ' : ''}${st.kind}${visited.has(id) ? ' · ✓' : ''}`;
  };
  const items: LabelIn[] = [...layout.nodes.values()].map((nd) => {
    const hub = nd.id === HUB;
    const title = hub ? '中央枢纽 · HUB' : byId.get(nd.id)!.title;
    const wc = textW(title, 13) + (hub ? 30 : 0);
    const w = hub ? wc : Math.max(wc, textW(kindText(nd.id), 10, true));
    const r = hub ? 16 : byId.get(nd.id)!.outside ? 9 : nd.lines.length > 1 ? 9 + (nd.lines.length - 1) * 7 : 6;
    return { id: nd.id, x: nd.p[0] * U, y: nd.p[1] * U, w, h: hub ? 16 : 31, wc, hc: 16, prio: labelPrio(hub, nd.lines.length), r };
  });
  const samples: { x: number; y: number }[] = [];
  layout.lines.forEach((l) => {
    for (let s = 0; s <= l.len; s += 8 / U) {
      const p = pointAt(l, s);
      samples.push({ x: p.x * U, y: p.y * U });
    }
  });
  const dots = [...layout.nodes.values()].map((nd) => ({ x: nd.p[0] * U, y: nd.p[1] * U, r: nd.id === HUB ? 18 : 10 + (nd.lines.length - 1) * 7 }));
  // Keep the map from growing much wider than the network, so it stays legible when scaled down.
  const tall = box.y1 - box.y0 > box.x1 - box.x0;
  const bounds = tall ? { x0: box.x0 * U - 130, y0: -1e6, x1: box.x1 * U + 130, y1: 1e6 } : undefined;
  const placed = placeLabels(items, { dots, samples, bounds, near: 7, far: 34, trackCost: 1.5 });
  const lbl = (id: string, x: number, y: number, extra: (tx: number, ty: number, anchor: string) => string) => {
    const o = placed.get(id)!;
    const [tx, anchor] = o.align === 'l' ? [x + o.dx, 'start'] : o.align === 'r' ? [x + o.dx + o.w, 'end'] : [x + o.dx + o.w / 2, 'middle'];
    const lead = o.leader ? `<line class="s-lead" x1="${x}" y1="${y}" x2="${(x + o.leader[0]).toFixed(1)}" y2="${(y + o.leader[1]).toFixed(1)}"/>` : '';
    return `<g class="s-lbl${o.mode === 'hidden' ? ' s-hid' : ''}">${lead}${extra(tx, y + o.dy + 12, anchor)}</g>`;
  };

  const stations = [...layout.nodes.values()]
    .map((nd) => {
      const [x, y] = [nd.p[0] * U, nd.p[1] * U];
      if (nd.id === HUB) {
        return `<g class="s-hub"><polygon points="${hex(x, y, 15)}"/>${lbl(nd.id, x, y, (tx, ty, a) => `<text x="${tx}" y="${ty}" text-anchor="${a}">中央枢纽 · HUB</text>`)}</g>`;
      }
      const st = byId.get(nd.id)!;
      const lis = nd.lines.join(' ');
      const done = visited.has(nd.id);
      const glyph = st.outside
        ? `<polygon class="s-out" points="${x},${y - 11} ${x + 9},${y} ${x},${y + 11} ${x - 9},${y}"/>`
        : nd.lines.length > 1
          ? `<rect class="s-x" x="${x - 9 - (nd.lines.length - 1) * 7}" y="${y - 9}" rx="9" width="${18 + (nd.lines.length - 1) * 14}" height="18"/>${nd.lines.map((li, k) => `<circle class="s-xr" cx="${x + (k - (nd.lines.length - 1) / 2) * 14}" cy="${y}" r="5" style="--c:${data.lines[li].color}"/>`).join('')}`
          : `<circle class="s-st" cx="${x}" cy="${y}" r="7"/>`;
      const ext = st.external ? ' target="_blank" rel="noopener"' : '';
      const full = placed.get(nd.id)!.mode !== 'compact';
      return `<a class="s-stn${done ? ' is-done' : ''}" href="${esc(st.url)}"${ext} data-lines="${lis}" aria-label="${esc(st.title)}（${esc(st.kind)}${done ? '，已读' : ''}${st.outside ? '，站外线路' : ''}）">
        ${done ? `<circle class="s-done" cx="${x}" cy="${y}" r="${nd.lines.length > 1 ? 19 : 13}"/>` : ''}${glyph}
        ${lbl(nd.id, x, y, (tx, ty, a) => `<text x="${tx}" y="${ty}" text-anchor="${a}">${esc(st.title)}</text>${full ? `<text class="s-kind" x="${tx}" y="${ty + 15}" text-anchor="${a}">${esc(kindText(nd.id))}</text>` : ''}`)}
      </a>`;
    })
    .join('');

  // The view box grows to whatever the labels need.
  let [bx0, by0, bx1, by1] = [box.x0 * U, box.y0 * U, box.x1 * U, box.y1 * U];
  items.forEach((it) => {
    const o = placed.get(it.id)!;
    bx0 = Math.min(bx0, it.x + o.dx);
    by0 = Math.min(by0, it.y + o.dy);
    bx1 = Math.max(bx1, it.x + o.dx + o.w);
    by1 = Math.max(by1, it.y + o.dy + o.h);
  });
  const m = 30;
  const x0 = bx0 - m, y0 = by0 - m, w = bx1 - bx0 + m * 2, h = by1 - by0 + m * 2;
  host.innerHTML = `<svg class="s-map" viewBox="${x0} ${y0} ${w} ${h}" role="group" aria-label="阅读指南线路图">
    <defs><pattern id="s-grid" width="${U}" height="${U}" patternUnits="userSpaceOnUse" x="0" y="0"><path d="M${U} 0H0V${U}" fill="none"/></pattern></defs>
    <rect class="s-bg" x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#s-grid)"/>
    ${paths}${stations}</svg>`;
  return {
    focus(li: number | null) {
      host.querySelectorAll<SVGGElement>('.s-line').forEach((g) => g.classList.toggle('is-dim', li !== null && g.dataset.li !== String(li)));
      host.querySelectorAll<SVGAElement>('.s-stn').forEach((a) => a.classList.toggle('is-dim', li !== null && !a.dataset.lines!.split(' ').includes(String(li))));
    },
  };
}

function hex(x: number, y: number, r: number) {
  return Array.from({ length: 6 }, (_, i) => `${(x + r * Math.cos((i * Math.PI) / 3)).toFixed(1)},${(y + r * Math.sin((i * Math.PI) / 3)).toFixed(1)}`).join(' ');
}
