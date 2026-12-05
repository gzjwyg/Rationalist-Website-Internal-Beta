// Build-time only: turns the glossary into the compact constellation embedded in /lab/.
// Runs in the page frontmatter, so none of this ships to the browser.

import type { Term } from '../lib/content/types.ts';
import type { LabData, LabNode } from './types.ts';

// Domain cluster centres sit on a tilted ring; HP names form a faint outer halo.
const DOMAINS = ['rationality', 'bias', 'ai-safety', 'ea', 'community'];
const CLUSTER_RADIUS = 34;
const HALO_RADIUS = 70;

// Small deterministic PRNG so every build produces the same layout.
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clusterCentre(domain: string): [number, number, number] {
  const i = Math.max(0, DOMAINS.indexOf(domain));
  const a = (i / DOMAINS.length) * Math.PI * 2 + 0.4;
  return [Math.cos(a) * CLUSTER_RADIUS, Math.sin(a * 2) * 4, Math.sin(a) * CLUSTER_RADIUS];
}

function trim(s: string | undefined, max = 90): string {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/** `uses` counts the pages each glossary id appears on (from the content build). */
export function buildLabData(glossary: Term[], uses: Map<string, number> = new Map()): LabData {
  const rand = rng(20260611);
  const terms = glossary.filter((t) => t.kind === 'term');
  const names = glossary.filter((t) => t.kind === 'name');
  const nodes: LabNode[] = [];
  const pos: [number, number, number][] = [];

  for (const t of terms) {
    const c = clusterCentre(t.domain ?? 'rationality');
    nodes.push({ id: t.id, zh: t.zh, en: t.en, note: trim(t.note), domain: t.domain ?? 'rationality', kind: 'term', imp: 0 });
    pos.push([c[0] + (rand() - 0.5) * 16, c[1] + (rand() - 0.5) * 10, c[2] + (rand() - 0.5) * 16]);
  }
  names.forEach((t, i) => {
    const a = (i / names.length) * Math.PI * 2;
    const r = HALO_RADIUS + (rand() - 0.5) * 8;
    nodes.push({ id: t.id, zh: t.zh, en: t.en, note: trim(t.note), domain: t.domain ?? 'hpmor', kind: 'name', imp: 0 });
    pos.push([Math.cos(a) * r, (rand() - 0.5) * 14 + Math.sin(a * 3) * 4, Math.sin(a) * r]);
  });

  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const links: [number, number, number][] = []; // [a, b, kind] 0 = see_also, 1 = cluster neighbour
  const seen = new Set<string>();
  const addLink = (a: number, b: number, kind: number) => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (a === b || seen.has(key)) return;
    seen.add(key);
    links.push([a, b, kind]);
  };
  for (const t of terms) for (const s of t.see_also ?? []) {
    const a = index.get(t.id), b = index.get(s);
    if (a !== undefined && b !== undefined) addLink(a, b, 0);
  }
  // A term whose note mentions another term's Chinese name is linked to it too.
  terms.forEach((t, a) => {
    terms.forEach((u, b) => {
      if (a !== b && u.zh.length > 1 && (t.note ?? '').includes(u.zh)) addLink(a, b, 0);
    });
  });

  // Force simulation: cluster pull, repulsion, springs on links.
  const n = terms.length;
  for (let step = 0; step < 260; step++) {
    const cool = 1 - step / 260;
    const force = pos.slice(0, n).map(() => [0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const c = clusterCentre(nodes[i].domain);
      for (let k = 0; k < 3; k++) force[i][k] += (c[k] - pos[i][k]) * (k === 1 ? 0.12 : 0.05);
      for (let j = i + 1; j < n; j++) {
        const d = [0, 1, 2].map((k) => pos[i][k] - pos[j][k]);
        const d2 = Math.max(4, d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
        if (d2 > 900) continue;
        const f = 6 / (d2 * Math.sqrt(d2));
        for (let k = 0; k < 3; k++) {
          force[i][k] += d[k] * f;
          force[j][k] -= d[k] * f;
        }
      }
    }
    for (const [a, b] of links) {
      if (a >= n || b >= n) continue;
      for (let k = 0; k < 3; k++) {
        const d = (pos[b][k] - pos[a][k]) * 0.01;
        force[a][k] += d;
        force[b][k] -= d;
      }
    }
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) pos[i][k] += Math.max(-0.6, Math.min(0.6, force[i][k])) * (0.3 + cool);
  }

  // Cluster-neighbour links (each term to its two nearest same-domain terms) give the map its web.
  for (let i = 0; i < n; i++) {
    const near = [];
    for (let j = 0; j < n; j++) {
      if (i === j || nodes[i].domain !== nodes[j].domain) continue;
      near.push({ j, d: pos[i].reduce((s, v, k) => s + (v - pos[j][k]) ** 2, 0) });
    }
    near.sort((x, y) => x.d - y.d);
    for (const { j } of near.slice(0, 2)) addLink(i, j, 1);
  }

  // Label importance: concept links and page usage count most, cluster-neighbour links break ties.
  const score = nodes.map((nd) => (nd.kind === 'name' ? -1 : 0) + (uses.get(nd.id) ?? 0) * 1.5);
  for (let k = 0; k < links.length; k++) {
    const [a, b, kind] = links[k];
    const w = kind === 0 ? 1 : 0.15;
    score[a] += w;
    score[b] += w;
  }
  const byScore = nodes.map((_, i) => i).sort((a, b) => score[b] - score[a]);
  byScore.forEach((i, r) => (nodes[i].imp = Math.round((1 - r / Math.max(1, byScore.length - 1)) * 100) / 100));

  return {
    nodes,
    pos: pos.flat().map((v) => Math.round(v * 10) / 10),
    links: links.flat(),
  };
}
