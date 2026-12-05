// The character sheet's charts on /me/ (docs/PROGRESSION.md): plain SVG, two series colours that
// pass colour-blind checks in both themes (--s-read blue = 熟练, --s-test orange = 实测), hairline
// grids, a tooltip on hover and keyboard focus, and a data table under each chart. Labels are
// inserted as text, never as HTML. The two line charts draw at their container's width (so text
// keeps its size); redraw them when it changes.

const NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.append(el);
  return el;
}

function text(parent: Element, x: number, y: number, s: string, cls: string, anchor = 'middle') {
  const t = svgEl('text', { x, y, class: cls, 'text-anchor': anchor }, parent);
  t.textContent = s;
  return t;
}

/** One tooltip per chart: rows of [colour key or null, value, label]. */
function tooltip(host: HTMLElement) {
  const tip = document.createElement('div');
  tip.className = 'ch-tip';
  tip.hidden = true;
  host.append(tip);
  return {
    show(x: number, y: number, title: string, rows: [string | null, string, string][]) {
      tip.replaceChildren();
      const h = document.createElement('p');
      h.className = 'ch-tip-h';
      h.textContent = title;
      tip.append(h);
      for (const [key, value, label] of rows) {
        const r = document.createElement('p');
        if (key) {
          const k = document.createElement('i');
          k.style.background = key;
          r.append(k);
        }
        const b = document.createElement('b');
        b.textContent = value;
        const s = document.createElement('span');
        s.textContent = label;
        r.append(b, s);
        tip.append(r);
      }
      tip.hidden = false;
      const hr = host.getBoundingClientRect();
      const left = Math.min(Math.max(8, x + 12), hr.width - tip.offsetWidth - 8);
      tip.style.left = `${left}px`;
      tip.style.top = `${Math.max(4, y - tip.offsetHeight - 10)}px`;
    },
    hide() {
      tip.hidden = true;
    },
  };
}

function table(host: HTMLElement, caption: string, head: string[], rows: string[][]) {
  const d = document.createElement('details');
  d.className = 'ch-table';
  const s = document.createElement('summary');
  s.textContent = '查看数据';
  const t = document.createElement('table');
  const c = document.createElement('caption');
  c.textContent = caption;
  t.append(c);
  const tr = document.createElement('tr');
  for (const h of head) {
    const th = document.createElement('th');
    th.textContent = h;
    tr.append(th);
  }
  t.append(tr);
  for (const r of rows) {
    const row = document.createElement('tr');
    for (const v of r) {
      const td = document.createElement('td');
      td.textContent = v;
      row.append(td);
    }
    t.append(row);
  }
  d.append(s, t);
  host.append(d);
}

const READ = 'var(--s-read)';
const TEST = 'var(--s-test)';
const pct = (x: number) => `${Math.round(x * 100)}%`;

// ---- skills: a radar of 熟练 and 实测 ------------------------------------------------------------

export interface SkillRow {
  zh: string;
  /** 0–1 along the rank ladder. */
  read: number;
  readLabel: string;
  /** 0–1, or null when never tested. */
  test: number | null;
  first: number | null;
}

export function radar(host: HTMLElement, rows: SkillRow[]) {
  host.replaceChildren();
  const S = 320;
  const c = S / 2;
  const R = 112;
  const n = rows.length;
  const svg = svgEl('svg', { viewBox: `0 0 ${S} ${S}`, class: 'ch-radar', role: 'img', 'aria-label': '能力图：每项能力的熟练与实测' }, host);
  const ang = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pt = (i: number, r: number) => [c + Math.cos(ang(i)) * r, c + Math.sin(ang(i)) * r];
  for (const f of [0.25, 0.5, 0.75, 1])
    svgEl('polygon', { points: rows.map((_, i) => pt(i, R * f).join(',')).join(' '), class: 'ch-grid' }, svg);
  rows.forEach((_, i) => {
    const [x, y] = pt(i, R);
    svgEl('line', { x1: c, y1: c, x2: x, y2: y, class: 'ch-grid' }, svg);
  });
  const shape = (vals: (number | null)[], color: string) => {
    const pts = vals.map((v, i) => pt(i, R * Math.max(0.02, v ?? 0)));
    svgEl('polygon', { points: pts.map((p) => p.join(',')).join(' '), fill: color, 'fill-opacity': 0.1, stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
    pts.forEach(([x, y], i) => vals[i] !== null && svgEl('circle', { cx: x, cy: y, r: 4, fill: color, class: 'ch-dot' }, svg));
  };
  shape(rows.map((r) => r.read), READ);
  if (rows.some((r) => r.test !== null)) shape(rows.map((r) => r.test), TEST);
  const tip = tooltip(host);
  rows.forEach((r, i) => {
    const [x, y] = pt(i, R + 22);
    const label = text(svg, x, y + 4, r.zh, 'ch-axis-label');
    // The hover target: a generous wedge around the axis.
    const a0 = ang(i - 0.5);
    const a1 = ang(i + 0.5);
    const wedge = svgEl('path', { d: `M${c},${c} L${c + Math.cos(a0) * (R + 34)},${c + Math.sin(a0) * (R + 34)} A${R + 34},${R + 34} 0 0 1 ${c + Math.cos(a1) * (R + 34)},${c + Math.sin(a1) * (R + 34)} Z`, class: 'ch-hit', tabindex: 0, role: 'img', 'aria-label': `${r.zh}：熟练 ${r.readLabel}，实测 ${r.test === null ? '无' : pct(r.test)}` }, svg);
    const show = () => {
      const hr = host.getBoundingClientRect();
      const lr = label.getBoundingClientRect();
      wedge.classList.add('is-on');
      tip.show(lr.left - hr.left + lr.width / 2, lr.top - hr.top, r.zh, [
        [READ, r.readLabel, '熟练（阅读）'],
        [TEST, r.test === null ? '还没有' : pct(r.test), r.first !== null && r.test !== null && r.first !== r.test ? `实测（起点 ${pct(r.first)}）` : '实测'],
      ]);
    };
    const hide = () => {
      wedge.classList.remove('is-on');
      tip.hide();
    };
    wedge.addEventListener('pointerenter', show);
    wedge.addEventListener('pointerleave', hide);
    wedge.addEventListener('focus', show);
    wedge.addEventListener('blur', hide);
  });
  const legend = document.createElement('p');
  legend.className = 'ch-legend';
  for (const [color, name] of [
    [READ, '熟练：读过多少、多难'],
    [TEST, '实测：训练和校准的成绩'],
  ]) {
    const s = document.createElement('span');
    const k = document.createElement('i');
    k.style.background = color;
    s.append(k, document.createTextNode(name));
    legend.append(s);
  }
  host.append(legend);
  table(host, '各项能力的熟练与实测', ['能力', '熟练', '实测', '起点'], rows.map((r) => [r.zh, r.readLabel, r.test === null ? '—' : pct(r.test), r.first === null ? '—' : pct(r.first)]));
}

// ---- calibration: stated probability against how often it came true -------------------------------

/** pairs: [stated probability 0–1, came true]. Folded to the side of the answer (≥ 50%). */
export function calibrationCurve(host: HTMLElement, pairs: [number, boolean][]) {
  host.replaceChildren();
  const folded = pairs.map(([p, y]) => (p >= 0.5 ? [p, y] : [1 - p, !y]) as [number, boolean]);
  const bins = [0.5, 0.6, 0.7, 0.8, 0.9].map((lo) => {
    const inBin = folded.filter(([p]) => p >= lo && (lo === 0.9 ? p <= 1 : p < lo + 0.1));
    return {
      lo,
      n: inBin.length,
      stated: inBin.length ? inBin.reduce((s, [p]) => s + p, 0) / inBin.length : lo + 0.05,
      actual: inBin.length ? inBin.filter(([, y]) => y).length / inBin.length : null,
    };
  });
  const W = Math.max(280, host.clientWidth || 340);
  const H = 260;
  const m = { l: 40, r: 12, t: 12, b: 34 };
  const x = (v: number) => m.l + ((v - 0.5) / 0.5) * (W - m.l - m.r);
  const y = (v: number) => H - m.b - v * (H - m.t - m.b);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ch-cal', role: 'img', 'aria-label': '校准曲线：你说的把握与实际正确率' }, host);
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    svgEl('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: 'ch-grid' }, svg);
    text(svg, m.l - 6, y(v) + 4, pct(v), 'ch-tick', 'end');
  }
  for (const v of [0.5, 0.6, 0.7, 0.8, 0.9, 1]) text(svg, x(v), H - m.b + 16, pct(v), 'ch-tick');
  text(svg, (m.l + W - m.r) / 2, H - 2, '你说的把握', 'ch-axis-title');
  // Perfect calibration: what you say is what happens.
  svgEl('line', { x1: x(0.5), y1: y(0.5), x2: x(1), y2: y(1), class: 'ch-ref' }, svg);
  text(svg, x(0.97), y(0.97) - 8, '完美校准', 'ch-ref-label', 'end');
  text(svg, x(0.98), y(0.3), '过度自信', 'ch-zone', 'end');
  text(svg, x(0.52), y(0.9), '过于保守', 'ch-zone', 'start');
  const pts = bins.filter((b) => b.actual !== null);
  if (pts.length > 1) svgEl('polyline', { points: pts.map((b) => `${x(b.stated)},${y(b.actual!)}`).join(' '), fill: 'none', stroke: TEST, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
  const tip = tooltip(host);
  for (const b of pts) {
    svgEl('circle', { cx: x(b.stated), cy: y(b.actual!), r: 5, fill: TEST, class: 'ch-dot' }, svg);
    const hit = svgEl('circle', { cx: x(b.stated), cy: y(b.actual!), r: 14, class: 'ch-hit', tabindex: 0, 'aria-label': `把握 ${pct(b.lo)}–${pct(b.lo + 0.1)}：${b.n} 次，实际对了 ${pct(b.actual!)}` }, svg);
    const show = () => {
      const hr = host.getBoundingClientRect();
      const cr = hit.getBoundingClientRect();
      tip.show(cr.left - hr.left + cr.width / 2, cr.top - hr.top, `说 ${pct(b.lo)}–${pct(Math.min(1, b.lo + 0.1))} 把握的时候`, [
        [TEST, pct(b.actual!), `实际正确（${b.n} 次）`],
        [null, pct(b.stated), '平均说的把握'],
      ]);
    };
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('pointerleave', () => tip.hide());
    hit.addEventListener('focus', show);
    hit.addEventListener('blur', () => tip.hide());
  }
  table(
    host,
    '校准：每个把握区间的实际正确率',
    ['你说的把握', '次数', '实际正确'],
    bins.map((b) => [`${pct(b.lo)}–${pct(Math.min(1, b.lo + 0.1))}`, String(b.n), b.actual === null ? '—' : pct(b.actual)]),
  );
}

// ---- growth: XP over time, with the level thresholds -------------------------------------------------

export function growthCurve(host: HTMLElement, points: { t: number; xp: number; why: string }[], levels: { level: number; zh: string; xp: number }[]) {
  host.replaceChildren();
  let total = 0;
  const series = points.map((p) => ({ ...p, total: (total += p.xp) }));
  const W = Math.max(280, host.clientWidth || 640);
  const H = 220;
  const m = { l: 36, r: 12, t: 14, b: 28 };
  const t0 = series[0].t;
  const t1 = Math.max(series[series.length - 1].t, t0 + 86400000);
  const nextLevel = levels.find((l) => l.xp > total);
  const top = Math.max(total, nextLevel?.xp ?? total) * 1.08 || 10;
  const x = (t: number) => m.l + ((t - t0) / (t1 - t0)) * (W - m.l - m.r);
  const y = (v: number) => H - m.b - (v / top) * (H - m.t - m.b);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ch-growth', role: 'img', 'aria-label': `成长曲线：累计 ${total} 经验` }, host);
  for (const l of levels.filter((l) => l.xp > 0 && l.xp <= top)) {
    svgEl('line', { x1: m.l, x2: W - m.r, y1: y(l.xp), y2: y(l.xp), class: 'ch-grid' }, svg);
    text(svg, m.l - 6, y(l.xp) + 4, `L${l.level}`, 'ch-tick', 'end');
    text(svg, W - m.r, y(l.xp) - 4, `${l.zh} · ${l.xp}`, 'ch-ref-label', 'end');
  }
  svgEl('line', { x1: m.l, x2: W - m.r, y1: y(0), y2: y(0), class: 'ch-axis' }, svg);
  const fmt = (t: number) => new Date(t).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
  text(svg, x(t0), H - 8, fmt(t0), 'ch-tick', 'start');
  text(svg, x(t1), H - 8, fmt(t1), 'ch-tick', 'end');
  const line = series.map((p) => `${x(p.t)},${y(p.total)}`);
  svgEl('path', { d: `M${x(t0)},${y(0)} L${line.join(' L')} L${x(series[series.length - 1].t)},${y(0)} Z`, fill: READ, 'fill-opacity': 0.1 }, svg);
  svgEl('polyline', { points: line.join(' '), fill: 'none', stroke: READ, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
  const last = series[series.length - 1];
  svgEl('circle', { cx: x(last.t), cy: y(last.total), r: 4, fill: READ, class: 'ch-dot' }, svg);
  // Crosshair: snaps to the nearest event.
  const cross = svgEl('line', { y1: m.t, y2: H - m.b, class: 'ch-cross', visibility: 'hidden' }, svg);
  const dot = svgEl('circle', { r: 4, fill: READ, class: 'ch-dot', visibility: 'hidden' }, svg);
  const tip = tooltip(host);
  const hit = svgEl('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, class: 'ch-hit', tabindex: 0, 'aria-label': `成长曲线，共 ${series.length} 次获得经验` }, svg);
  let k = series.length - 1;
  const at = (i: number) => {
    k = Math.max(0, Math.min(series.length - 1, i));
    const p = series[k];
    const px = x(p.t);
    cross.setAttribute('x1', String(px));
    cross.setAttribute('x2', String(px));
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', String(px));
    dot.setAttribute('cy', String(y(p.total)));
    dot.setAttribute('visibility', 'visible');
    const sr = svg.getBoundingClientRect();
    const hr = host.getBoundingClientRect();
    const scale = sr.width / W;
    tip.show(sr.left - hr.left + px * scale, sr.top - hr.top + y(p.total) * scale, new Date(p.t).toLocaleDateString('zh-CN'), [
      [READ, `${p.total}`, '累计经验'],
      [null, `+${p.xp}`, p.why],
    ]);
  };
  const hide = () => {
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
    tip.hide();
  };
  hit.addEventListener('pointermove', (e) => {
    const sr = svg.getBoundingClientRect();
    const t = t0 + (((e.clientX - sr.left) / sr.width) * W - m.l) / (W - m.l - m.r) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < series.length; i++) if (Math.abs(series[i].t - t) < Math.abs(series[best].t - t)) best = i;
    at(best);
  });
  hit.addEventListener('pointerleave', hide);
  hit.addEventListener('focus', () => at(k));
  hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      at(k + (e.key === 'ArrowRight' ? 1 : -1));
    }
  });
  table(host, '每次获得的经验', ['日期', '来源', '经验', '累计'], series.map((p) => [new Date(p.t).toLocaleDateString('zh-CN'), p.why, `+${p.xp}`, String(p.total)]));
}
