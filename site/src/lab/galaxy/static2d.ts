// Static 2D galaxy (reduced motion, no WebGL2, ?static=1): an SVG map seen from straight above, with
// territory hulls, hyperlanes and the same links as the live map.

import { ARMS, armPoint } from './layout.ts';
import { buildClaims } from './claims.ts';
import { F_RESOURCE, F_UNSURVEYED } from './types.ts';
import type { GalaxyData } from './types.ts';

const NS = 'http://www.w3.org/2000/svg';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const f3 = (v: number) => v.toFixed(3);

export function renderStatic(el: HTMLElement, data: GalaxyData) {
  const { systems, factions, lanes } = data;
  const R = 0.1;
  const parts: string[] = [];
  parts.push(`<defs>
    <radialGradient id="gs-core"><stop offset="0" stop-color="#fff3d6" stop-opacity=".95"/><stop offset=".12" stop-color="#ffcf8a" stop-opacity=".5"/><stop offset=".5" stop-color="#3b4e9a" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
    <filter id="gs-blur"><feGaussianBlur stdDeviation=".03"/></filter>
  </defs>`);
  parts.push(`<circle r="1.3" fill="url(#gs-core)"/>`);
  // Arms: soft glowing bands.
  for (let k = 0; k < ARMS; k++) {
    const pts: string[] = [];
    for (let r = 0.1; r <= 1.08; r += 0.02) pts.push(armPoint(k, r).map(f3).join(','));
    parts.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="#7d93ff" stroke-opacity=".18" stroke-width=".09" filter="url(#gs-blur)"/>`);
    parts.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="#c8d4ff" stroke-opacity=".12" stroke-width=".012"/>`);
  }
  for (const r of [0.25, 0.5, 0.75, 1]) parts.push(`<circle r="${r}" fill="none" stroke="#8fb0ff" stroke-opacity=".07" stroke-width=".003"/>`);

  // Territories: a union of discs per faction (its systems plus its claim along the arm), filled
  // softly with its outer edge stroked.
  const claims = buildClaims(data);
  factions.forEach((fa, fi) => {
    const own = systems.filter((s) => s.f === fi);
    if (!own.length) return;
    const claim = claims.filter((c) => c.f === fi && Math.max(...c.src.map((p) => p[1])) > 0.5);
    const discs =
      own.map((s) => `<circle cx="${f3(s.x)}" cy="${f3(s.y)}" r="${R}"/>`).join('') +
      claim.map((c) => `<circle cx="${f3(c.x)}" cy="${f3(c.y)}" r="${R * 0.6}"/>`).join('');
    parts.push(`<mask id="gs-m${fi}" maskUnits="userSpaceOnUse" x="-2" y="-2" width="4" height="4"><rect x="-2" y="-2" width="4" height="4" fill="#fff"/><g fill="#000">${discs}</g></mask>`);
    parts.push(`<g fill="${fa.color}" opacity=".14">${discs}</g>`);
    parts.push(`<g fill="none" stroke="${fa.color}" stroke-width=".012" mask="url(#gs-m${fi})">${discs}</g>`);
  });

  for (const [a, b, kind] of lanes) {
    const A = systems[a], B = systems[b];
    const col = kind === 1 ? '#ffe7a8' : kind === 2 ? '#6fd0ff' : A.f >= 0 ? factions[A.f].color : '#8790a0';
    const op = kind === 2 ? 0.12 : A.f === F_UNSURVEYED ? 0.2 : 0.55;
    parts.push(`<line x1="${f3(A.x)}" y1="${f3(A.y)}" x2="${f3(B.x)}" y2="${f3(B.y)}" stroke="${col}" stroke-opacity="${op}" stroke-width=".004"/>`);
  }

  for (const s of systems) {
    const col = s.f >= 0 ? factions[s.f].color : s.f === F_RESOURCE ? '#8fd8ff' : '#7a8090';
    const rr = s.f === F_RESOURCE ? 0.004 : s.f === F_UNSURVEYED ? 0.005 : 0.013;
    const op = s.f === F_RESOURCE ? 0.45 : s.f === F_UNSURVEYED ? 0.5 : 1;
    const dot = `<circle cx="${f3(s.x)}" cy="${f3(s.y)}" r="${rr}" fill="${col}" fill-opacity="${op}"/>` + (s.f >= 0 ? `<circle cx="${f3(s.x)}" cy="${f3(s.y)}" r="${rr * 0.45}" fill="#fff"/>` : '');
    const title = `<title>${esc(s.t)}${s.s ? ` · ${esc(s.s)}` : ''}</title>`;
    parts.push(s.u ? `<a href="${esc(s.u)}"${s.ext ? ' target="_blank" rel="noopener"' : ''}>${title}${dot}</a>` : `<g>${title}${dot}</g>`);
    if (s.i >= 2 && s.f >= 0)
      parts.push(`<text x="${f3(s.x + 0.022)}" y="${f3(s.y + 0.008)}" class="gs-label">${esc(s.t.length > 14 ? s.t.slice(0, 13) + '…' : s.t)}</text>`);
  }
  factions.forEach((fa, fi) => {
    const own = systems.filter((s) => s.f === fi);
    if (!own.length) return;
    const x = own.reduce((a, s) => a + s.x, 0) / own.length;
    const y = own.reduce((a, s) => a + s.y, 0) / own.length;
    const big = !fa.foreign;
    // Push the name outward from the core so neighbouring factions do not collide.
    const l = Math.hypot(x, y) || 1;
    const push = 0.27;
    const lx = big ? x + (x / l) * push : x;
    const ly = big ? y + (y / l) * push + 0.02 : y - 0.075;
    parts.push(`<text x="${f3(lx)}" y="${f3(ly)}" class="gs-faction${big ? '' : ' is-foreign'}" fill="${fa.color}" text-anchor="middle">${esc(big ? `${fa.name} ${fa.en}` : fa.name)}</text>`);
  });
  const fr = systems.filter((s) => s.f === F_UNSURVEYED);
  if (fr.length) {
    const s = fr[Math.floor(fr.length * 0.3)];
    parts.push(`<text x="${f3(s.x)}" y="${f3(s.y + 0.09)}" class="gs-faction is-frontier" text-anchor="middle">未勘测星域 · ${fr.length}</text>`);
  }
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '-1.42 -1.42 2.84 2.84');
  svg.setAttribute('class', 'gx-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '理性文库星图：各栏目的译文如星系分布');
  svg.innerHTML = parts.join('');
  el.replaceChildren(svg);
  el.hidden = false;
}
