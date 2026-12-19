import { describe, expect, it } from 'vitest';
import { graphData, layout } from './graph.ts';
import type { Backlink, Guide, Piece, SiteData, Term, Work } from './content/types.ts';

const piece = (key: string, title: string, terms: string[] = []) =>
  ({ key, url: `/${key}/`, kind: key.startsWith('fiction') ? 'chapter' : 'article', meta: { title }, terms }) as unknown as Piece;
const a = piece('library/a', '甲', ['bayes', 'someone']);
const b = piece('library/b', '乙', ['bayes']);
const ch = piece('fiction/w/1', '1');
const work = { slug: 'w', url: '/fiction/w/', meta: { title: '作品' }, chapters: [ch] } as unknown as Work;
const guide = { slug: 'g', url: '/guides/g/', title: '指南' } as unknown as Guide;
const from = (url: string, kind: Backlink['from']['kind']) => ({ from: { url, title: '', kind }, before: '', text: '', after: '' }) as Backlink;
const data = {
  articles: [a, b],
  works: [work],
  shows: [],
  guides: [guide],
  pieces: new Map([a, b, ch].map((p) => [p.key, p])),
  glossaryById: new Map([
    ['bayes', { id: 'bayes', zh: '贝叶斯', kind: 'term' } as Term],
    ['someone', { id: 'someone', zh: '某人', kind: 'name' } as Term],
  ]),
  backlinks: new Map([
    ['/library/a/', [from('/fiction/w/1/', 'chapter'), from('/guides/g/', 'guide'), from('/library/b/', 'article')]],
    ['/library/b/', [from('/guides/g/', 'guide')]],
  ]),
} as unknown as SiteData;

describe('关系图', () => {
  const d = graphData(data);

  it('draws chapters as their work, guides and concepts as their own dots', () => {
    expect(d.nodes.map((n) => n.id).sort()).toEqual(['fiction/w', 'glossary/bayes', 'guides/g', 'library/a', 'library/b']);
    expect(d.edges.map((e) => `${e.a}~${e.b}:${e.kind}`).sort()).toEqual([
      'fiction/w~library/a:link',
      'guides/g~library/a:guide',
      'guides/g~library/b:guide',
      'library/a~glossary/bayes:term',
      'library/b~glossary/bayes:term',
      'library/b~library/a:link',
    ]);
  });

  it('lays the dots out the same way every time, inside the picture', () => {
    const one = layout(d);
    const two = layout(graphData(data));
    expect(one.nodes).toEqual(two.nodes);
    for (const n of one.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThanOrEqual(one.width);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeLessThanOrEqual(one.height);
    }
    const dist = (p: string, q: string) => {
      const [m, n] = [one.nodes.find((x) => x.id === p)!, one.nodes.find((x) => x.id === q)!];
      return Math.hypot(m.x - n.x, m.y - n.y);
    };
    expect(dist('library/a', 'library/b')).toBeGreaterThan(20);
  });

  it('keeps the pages clear of each other on a site with many concepts', () => {
    // 20 pages sharing 120 concepts, about the size of the running site.
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pages = Array.from({ length: 20 }, (_, i) => ({ id: `fiction/w${i}`, kind: 'work' as const, label: `作品${i}`, url: '/' }));
    const terms = Array.from({ length: 120 }, (_, i) => ({ id: `glossary/t${i}`, kind: 'term' as const, label: `术语${i}`, url: '/' }));
    const edges = new Map<string, { a: string; b: string; kind: 'term' }>();
    for (const p of pages) for (let j = 0; j < 15; j++) edges.set(`${p.id}|${j}`, { a: p.id, b: terms[Math.floor(rnd() * 120)].id, kind: 'term' });
    const g = layout({ nodes: [...pages, ...terms], edges: [...new Map([...edges.values()].map((e) => [`${e.a}|${e.b}`, e])).values()] });
    expect(g.height).toBeGreaterThan(640);
    const placed = g.nodes.filter((n) => n.kind !== 'term');
    let nearest = Infinity;
    for (const a of placed) for (const b of placed) if (a !== b) nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.y - b.y));
    expect(nearest).toBeGreaterThan(40);
    for (const n of g.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThanOrEqual(g.width);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeLessThanOrEqual(g.height);
    }
  });
});
