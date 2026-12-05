// The departure board: split-flap tiles for the big destination line, decoding text for names,
// dot-matrix text for notes. Every [data-f] element starts scrambled and settles unit by unit,
// staggered down the board. A unit is one CJK character or a whole Latin run like HPMOR; spaces
// are narrow gaps, never blank tiles.

import type { RLine, RoutesData } from './data.ts';

const LATIN = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789#/+-';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const pad = (n: number) => String(n).padStart(2, '0');

/** Units of a string: Latin / digit runs stay whole, everything else is one character. */
export const units = (s: string) => s.match(/[A-Za-z0-9][A-Za-z0-9.'’-]*|\s+|./gsu) ?? [];
/** Split-flap tiles: one cell per unit; spaces become narrow gaps. */
const tiles = (s: string, cls = '') => `<span class="fl tiles ${cls}" data-f="${esc(s)}">${units(s).map((u) => (/^\s/.test(u) ? '<i class="sp"></i>' : '<i> </i>')).join('')}</span>`;
/** Proportional text that decodes in place. */
const txt = (s: string, cls = '') => `<span class="fl txt ${cls}" data-f="${esc(s)}">${esc(s)}</span>`;
const dots = (s: string, cls = '') => `<span class="fl dots ${cls}" data-f="${esc(s)}"></span>`;

export function lineNo(line: RLine) {
  return pad(line.order);
}

export function idleBoard(data: RoutesData, visited: Set<string>) {
  const rows = data.lines
    .map((l, i) => {
      const done = l.stops.filter((s) => visited.has(s.id)).length;
      return `<li style="--c:${l.color}" data-li="${i}"><span class="bd-no">${lineNo(l)}</span>${txt(l.motivation, 'bd-dest-s')}<span class="bd-cnt">${dots(`${l.stops.length} 站`)}</span><span class="bd-st">${dots(done ? `${done}/${l.stops.length} 已达` : '待发')}</span></li>`;
    })
    .join('');
  return `
    <header class="bd-head"><span>${dots('DEPARTURES · 出发')}</span><span class="bd-clock" data-clock></span></header>
    <p class="bd-ask">${tiles('请选择出发理由', 'bd-big')}</p>
    <p class="bd-ask-en">${dots('PLEASE SELECT A REASON FOR DEPARTURE')}</p>
    <ol class="bd-table"><li class="bd-th"><span>LINE</span><span>DESTINATION 目的地</span><span>STOPS</span><span>STATUS</span></li>${rows}</ol>`;
}

export function lineBoard(data: RoutesData, li: number, visited: Set<string>, interchanges: Map<string, number[]>) {
  const l = data.lines[li];
  const byId = new Map(data.stations.map((s) => [s.id, s]));
  const done = l.stops.filter((s) => visited.has(s.id)).length;
  const stops = l.stops
    .map((stop, k) => {
      const st = byId.get(stop.id)!;
      const xs = (interchanges.get(stop.id) ?? []).filter((x) => x !== li);
      const tags = [
        visited.has(stop.id) ? '<b class="tag ok">✓ 已读</b>' : '',
        st.outside ? '<b class="tag out">⇗ 站外</b>' : '',
        ...xs.map((x) => `<b class="tag xf" style="--x:${data.lines[x].color}">⇄ ${lineNo(data.lines[x])}</b>`),
      ].join('');
      return `<li class="${visited.has(stop.id) ? 'is-done' : ''} ${st.outside ? 'is-out' : ''}"><span class="bd-k">${pad(k + 1)}</span><a class="bd-stop" title="打开《${esc(st.title)}》" href="${esc(st.url)}"${st.external ? ' target="_blank" rel="noopener"' : ''}>${txt(st.title, 'bd-name')}${dots(stop.note, 'bd-note')}</a><span class="bd-tags">${tags}</span></li>`;
    })
    .join('');
  return `
    <header class="bd-head"><span>${dots('DEPARTURES · 出发')}</span><span class="bd-clock" data-clock></span></header>
    <div class="bd-line" style="--c:${l.color}">
      <span class="bd-no big fl" data-f="${lineNo(l)}">${lineNo(l)}</span>
      <span class="bd-ttl"><small>LINE ${lineNo(l)} · ${esc(l.slug.toUpperCase())}</small>${txt(l.title, 'bd-title')}</span>
    </div>
    <div class="bd-dest"><small>DESTINATION · 目的地</small>${tiles(l.motivation, 'bd-big')}</div>
    ${l.summary ? `<p class="bd-sum">${dots(l.summary)}</p>` : ''}
    <ol class="bd-stops" style="--c:${l.color}">${stops}</ol>
    <footer class="bd-foot">
      <span>${dots(`${l.stops.length} STOPS · ${done} VISITED`)}</span>
      <button type="button" class="bd-go ui-btn is-primary" data-act="board" style="--c:${l.color}"><b>乘坐</b> <span class="ui-en">BOARD</span> →</button>
    </footer>`;
}

interface Item {
  el: HTMLElement;
  final: string[];
  cells: HTMLElement[] | null;
  start: number;
  rate: number;
}

export interface Board {
  set(html: string, instant?: boolean): void;
  update(dt: number): boolean;
  finish(): void;
}

export function createBoard(root: HTMLElement, pool: string, onFlap: () => void): Board {
  const glyphs = [...new Set([...pool.replace(/[\sA-Za-z0-9]/g, '')])];
  if (!glyphs.length) glyphs.push('#');
  const latin = [...LATIN];
  const rnd = () => glyphs[(Math.random() * glyphs.length) | 0];
  const rl = () => latin[(Math.random() * latin.length) | 0];
  // A scrambled stand-in of the same kind and length (Latin for Latin, CJK for CJK).
  const like = (u: string) => (/^\s/.test(u) ? u : /^[A-Za-z0-9]/.test(u) ? Array.from(u, rl).join('') : /[\u2E80-\uFFEF]/.test(u) ? rnd() : rl());
  let items: Item[] = [];
  let t = 0;

  function set(html: string, instant = false) {
    root.innerHTML = html;
    t = 0;
    items = [...root.querySelectorAll<HTMLElement>('[data-f]')].map((el, i) => {
      const final = units(el.dataset.f ?? '');
      const cells = el.classList.contains('tiles') ? [...el.querySelectorAll<HTMLElement>('i')] : null;
      return { el, final, cells, start: i * 0.05, rate: cells ? 22 : el.classList.contains('txt') ? 40 : 90 };
    });
    if (instant) finish();
  }

  function draw(it: Item, n: number) {
    if (it.cells) {
      it.cells.forEach((c, k) => {
        if (c.classList.contains('sp')) return;
        const ch = k < n ? it.final[k] : k < n + 4 ? like(it.final[k]) : ' ';
        if (c.textContent !== ch) {
          c.textContent = ch;
          c.classList.toggle('on', k < n);
        }
      });
    } else if (it.el.classList.contains('txt')) {
      // Settled text, then the rest of the line scrambled at full length so nothing reflows.
      const rest = it.final.slice(n).map(like).join('');
      it.el.innerHTML = esc(it.final.slice(0, n).join('')) + (rest ? `<span class="sc">${esc(rest)}</span>` : '');
    } else {
      it.el.textContent = it.final.slice(0, n).join('') + it.final.slice(n, n + 6).map(like).join('');
    }
  }

  function update(dt: number) {
    if (!items.length) return false;
    t += dt;
    let busy = false;
    for (const it of items) {
      const n = Math.max(0, Math.floor((t - it.start) * it.rate));
      if (n >= it.final.length + 1 && it.el.dataset.done) continue;
      draw(it, Math.min(n, it.final.length));
      if (n > it.final.length) it.el.dataset.done = '1';
      else busy = true;
    }
    if (busy) onFlap();
    else items = [];
    return busy;
  }

  function finish() {
    for (const it of items) draw(it, it.final.length);
    items = [];
  }

  return { set, update, finish };
}
