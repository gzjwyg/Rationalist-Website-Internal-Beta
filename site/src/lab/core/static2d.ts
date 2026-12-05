// 2D fallback (no WebGL2, reduced motion, or ?static=1): the same core drawn once in SVG, with the
// same evidence field, spoiler shell, satellites and quote cards. Motion is CSS only (and off when
// the visitor prefers reduced motion).

import type { CoreData, CoreView, Mode, SatSpec, ScopeKey } from './types.ts';
import { GLASS_R, ORBIT_R, RINGS, attractor, layoutField, rng, shellRadius } from './field.ts';
import { coreAnchor, isPortrait } from './layout.ts';

const NS = 'http://www.w3.org/2000/svg';
const VB = 7.2;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.append(e);
  return e;
}

/** Slightly elevated orthographic view. */
const proj = (x: number, y: number, z: number): [number, number] => [x, -y * 0.94 + z * 0.22];
const f2 = (n: number) => n.toFixed(2);

export function createStatic(o: {
  host: HTMLElement;
  labels: HTMLElement;
  data: CoreData;
  reduced: boolean;
  onSatellite(n: number, el: HTMLElement, hover: boolean): void;
}): CoreView {
  const { host, data } = o;
  host.hidden = false;
  host.classList.toggle('is-still', o.reduced);
  const svg = el('svg', { viewBox: `${-VB} ${-VB} ${VB * 2} ${VB * 2}`, class: 'cr-svg', role: 'img', 'aria-label': '推理核心（静态版）' }, host);
  const defs = el('defs', {}, svg);
  defs.innerHTML = `
    <radialGradient id="cr-g-heart"><stop offset="0" stop-color="#fff"/><stop offset=".18" stop-color="var(--core-a)" stop-opacity=".9"/><stop offset="1" stop-color="var(--core-a)" stop-opacity="0"/></radialGradient>
    <radialGradient id="cr-g-glass"><stop offset=".72" stop-color="var(--core-b)" stop-opacity="0"/><stop offset=".97" stop-color="var(--core-a)" stop-opacity=".22"/><stop offset="1" stop-color="var(--core-a)" stop-opacity=".5"/></radialGradient>
    <radialGradient id="cr-g-shell"><stop offset=".86" stop-color="#c9a0ff" stop-opacity="0"/><stop offset="1" stop-color="#c9a0ff" stop-opacity=".14"/></radialGradient>
    <linearGradient id="cr-g-beam" x1="0" x2="1"><stop offset="0" stop-color="#8fdcff" stop-opacity=".28"/><stop offset="1" stop-color="#8fdcff" stop-opacity="0"/></linearGradient>`;

  // Evidence field.
  const pos = layoutField(data);
  const fieldG = el('g', { class: 's-field' }, svg);
  const dots: SVGCircleElement[] = data.items.map((it, i) => {
    const [x, y] = proj(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const r = it.k === 'hpmor' ? 0.035 : it.k === 'term' ? 0.026 : 0.06;
    return el('circle', { cx: f2(x), cy: f2(y), r, class: `k-${it.k}` }, fieldG);
  });
  const shell = el('circle', { r: 3, class: 's-shell', fill: 'url(#cr-g-shell)' }, svg);

  // Beam (thinking only).
  const beam = el('g', { class: 's-beam' }, svg);
  el('path', { d: `M0 0 L${VB} -0.9 L${VB} 0.9 Z`, fill: 'url(#cr-g-beam)' }, beam);

  // Rings: ellipses, each spun by CSS.
  const ringG = el('g', { class: 's-rings' }, svg);
  RINGS.forEach((r, i) => {
    const g = el('g', { class: `s-ring s-ring-${i}`, transform: `rotate(${[-18, 24, 70][i]})` }, ringG);
    el('ellipse', { rx: r, ry: r * [0.3, 0.42, 0.24][i] }, g);
    el('ellipse', { rx: r, ry: r * [0.3, 0.42, 0.24][i], class: 'arc', pathLength: 100 }, g);
  });

  // Filaments: short windows of the same attractor the 3D core flows along.
  const traj = attractor(24000);
  const filG = el('g', { class: 's-fil' }, svg);
  const r = rng(3);
  for (let f = 0; f < 90; f++) {
    const start = Math.floor(r() * (traj.length / 3 - 200));
    const pts: string[] = [];
    for (let j = 0; j < 46; j++) {
      const i = (start + j * 3) * 3;
      const [x, y] = proj(traj[i], traj[i + 1], traj[i + 2]);
      pts.push(`${f2(x)},${f2(y)}`);
    }
    el('polyline', { points: pts.join(' '), style: `opacity:${(0.25 + r() * 0.5).toFixed(2)}` }, filG);
  }
  el('circle', { r: GLASS_R, class: 's-glass', fill: 'url(#cr-g-glass)' }, svg);
  el('circle', { r: 1.0, class: 's-heart', fill: 'url(#cr-g-heart)' }, svg);

  const orbitG = el('g', { class: 's-orbits' }, svg);
  const satG = el('g', { class: 's-sats' }, svg);
  const shellLabel = document.createElement('div');
  shellLabel.className = 'cr-shell-label';
  o.labels.append(shellLabel);

  let panel = false;
  let shellR = 3;
  let spoiler: number | null = 8;
  let sats: { spec: SatSpec; dot: SVGCircleElement; label: HTMLButtonElement; at: [number, number]; failed: boolean }[] = [];

  function place() {
    const w = innerWidth, h = innerHeight;
    const a = coreAnchor(panel, w, h);
    const size = isPortrait(w, h) ? Math.min(w * 1.3, h * 0.8) / (panel ? 1.45 : 1) : Math.min(h * 1.1, w * 0.8);
    host.style.width = host.style.height = `${size}px`;
    host.style.left = `${a.x * w - size / 2}px`;
    host.style.top = `${a.y * h - size / 2}px`;
    placeLabels();
  }

  function toScreen(x: number, y: number): [number, number] {
    const rect = host.getBoundingClientRect();
    return [rect.left + ((x + VB) / (VB * 2)) * rect.width, rect.top + ((y + VB) / (VB * 2)) * rect.height];
  }

  function placeLabels() {
    for (const s of sats) {
      const [x, y] = toScreen(...s.at);
      s.label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    const [x, y] = toScreen(shellR * 0.7, -shellR * 0.7);
    shellLabel.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    shellLabel.textContent = spoiler === null ? '阅读进度 · 已读完' : `阅读进度 CH-${String(spoiler).padStart(2, '0')}`;
  }

  function paintField() {
    data.items.forEach((it, i) => {
      if (it.k !== 'hpmor') return;
      const rr = Math.hypot(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      dots[i].classList.toggle('is-out', rr > shellR);
    });
    shell.setAttribute('r', f2(shellR));
  }

  const view: CoreView = {
    setMode(m: Mode) {
      host.dataset.mode = m;
      document.body.dataset.coreMode = m;
    },
    keystroke() {
      host.classList.remove('is-pulse');
      void host.offsetWidth;
      host.classList.add('is-pulse');
      view.setMode('listening');
    },
    spark(x, y) {
      if (o.reduced) return;
      const [cx, cy] = toScreen(0, 0);
      const s = document.createElement('i');
      s.className = 'cr-spark2d';
      o.labels.append(s);
      const mx = (cx + x) / 2, my = Math.min(cy, y) - 60;
      s.animate(
        [
          { transform: `translate(${cx}px, ${cy}px)`, opacity: 0 },
          { transform: `translate(${mx}px, ${my}px)`, opacity: 1, offset: 0.45 },
          { transform: `translate(${x}px, ${y}px)`, opacity: 0.2 },
        ],
        { duration: 700, easing: 'cubic-bezier(.5,0,.3,1)' },
      ).onfinish = () => s.remove();
    },
    detach(specs) {
      view.clearSatellites();
      sats = specs.map((spec, i) => {
        const a = (i / Math.max(1, specs.length)) * Math.PI * 2 - 0.9;
        const incl = i % 2 ? -0.35 : 0.3;
        const x = Math.cos(a) * ORBIT_R, z = Math.sin(a) * ORBIT_R;
        const at = proj(x, z * Math.sin(incl), z * Math.cos(incl));
        el('ellipse', { rx: ORBIT_R, ry: ORBIT_R * 0.3, transform: `rotate(${incl * 40})`, class: 's-orbit' }, orbitG);
        const dot = el('circle', { cx: f2(at[0]), cy: f2(at[1]), r: 0.11, class: 's-sat' }, satG);
        dots[spec.from]?.classList.add('is-taken');
        const label = document.createElement('button');
        label.type = 'button';
        label.className = 'cr-sat is-locked';
        label.innerHTML = '<i></i><span></span>';
        label.querySelector('span')!.textContent = spec.label;
        label.addEventListener('click', () => o.onSatellite(spec.n, label, false));
        label.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && o.onSatellite(spec.n, label, true));
        o.labels.append(label);
        return { spec, dot, label, at, failed: false };
      });
      placeLabels();
    },
    resolve(covered) {
      if (covered) return;
      for (const s of sats) {
        s.failed = true;
        s.label.classList.add('is-failed');
        s.label.classList.remove('is-locked');
        s.dot.classList.add('is-failed');
      }
      orbitG.replaceChildren();
    },
    clearSatellites() {
      for (const s of sats) {
        s.label.remove();
        dots[s.spec.from]?.classList.remove('is-taken');
      }
      sats = [];
      orbitG.replaceChildren();
      satG.replaceChildren();
    },
    setScope(s: ScopeKey) {
      host.dataset.scope = s;
      shellLabel.hidden = s === 'library';
    },
    setSpoiler(ch) {
      spoiler = ch;
      shellR = shellRadius(ch, data.chapters);
      paintField();
      placeLabels();
    },
    setLayout(open) {
      panel = open;
      place();
    },
    highlight(n) {
      for (const s of sats) s.label.classList.toggle('is-active', s.spec.n === n);
    },
    advance() {},
    render() {},
    resize: place,
  };
  view.setMode('idle');
  place();
  paintField();
  return view;
}
