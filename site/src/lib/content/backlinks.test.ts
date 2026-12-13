import { describe, expect, it } from 'vitest';
import { computeBacklinks, htmlText } from './backlinks.ts';
import { linkConsistency } from './check.ts';
import type { Block, Guide, Piece, SiteData } from './types.ts';

const block = (n: number, zhHtml: string, enHtml: string | null = null, zhText = htmlText(zhHtml)): Block =>
  ({ id: `p-${n}`, n, fp: 'x', zhHtml, enHtml, zhText, enText: '' }) as Block;
const piece = (url: string, title: string, blocks: Block[], kind: Piece['kind'] = 'article') =>
  ({ key: url.replace(/^\/|\/$/g, ''), url, kind, dir: url, meta: { title }, blocks, notes: [] }) as unknown as Piece;

const target = piece('/library/a/', '察觉你的困惑', [block(1, '<p>一</p>'), block(2, '<p>二</p>')]);
const linker = piece('/library/b/', '另一篇', [
  block(1, '<p>开头一句。这里要读<a class="local" href="/library/a/#p-2" data-quote="二">察觉你的困惑 · 第 2 段</a>，然后继续。后面还有很多话。</p>'),
  block(2, '<p>再提一次<a href="/library/a/">它</a>，又一次<a href="/library/a/">它</a>。</p>'),
  block(3, '<figure class="quote-embed"><blockquote><p>二</p></blockquote><figcaption><a class="quote-src local" href="/library/a/#p-2" data-embed>察觉你的困惑 · 第 2 段</a></figcaption></figure>'),
  block(4, '<p>链到自己<a href="/library/b/">本篇</a>。</p>'),
]);
const chapter = piece('/fiction/w/1-2/', '1.2', [block(1, '<p>见<a href="/library/a/">这篇</a>。</p>')], 'chapter');
const guide = { url: '/guides/g/', title: '入门', items: [{ url: '/library/a/', note: '先读这篇。', external: false }] } as unknown as Guide;

describe('反向链接', () => {
  const map = computeBacklinks([target, linker, chapter], [guide], [{ url: '/fiction/w/', title: '作品', items: [chapter] }]);
  const list = map.get('/library/a/')!;

  it('lists each linking paragraph once, with the sentence around the link and the paragraph it points at', () => {
    expect(list.map((b) => [b.from.title, b.n])).toEqual([
      ['1.2', 1],
      ['另一篇', 1],
      ['另一篇', 2],
      ['另一篇', 3],
      ['入门', undefined],
    ]);
    expect(list[1]).toMatchObject({ to: 2, before: '这里要读', text: '察觉你的困惑 · 第 2 段', after: '，然后继续。' });
    expect(list[0].from).toMatchObject({ kind: 'chapter', group: '作品' });
  });

  it('marks embeds, keeps guides last and leaves out links to the page itself', () => {
    expect(list[3]).toMatchObject({ embed: true, to: 2, after: '二' });
    expect(list[4]).toMatchObject({ from: { kind: 'guide', url: '/guides/g/' }, after: '先读这篇。' });
    expect(map.has('/library/b/')).toBe(false);
  });
});

describe('链接检查', () => {
  it('warns when the translation lost a link the original has, and hints at unlinked mentions', () => {
    const lost = piece('/library/c/', '第三篇', [
      block(1, '<p>没有链接。</p>', '<p>See <a class="local" href="/library/a/">this</a>.</p>'),
      block(2, '<p>正如察觉你的困惑里说的。</p>'),
    ]);
    const data = { pieces: new Map([target, lost].map((p) => [p.key, p])), works: [], shows: [] } as unknown as SiteData;
    const issues = linkConsistency(data);
    expect(issues.map((i) => [i.level, i.where])).toEqual([
      ['warning', '/library/c/ #p-1'],
      ['info', '/library/c/ #p-2'],
    ]);
    expect(issues[0].message).toContain('[[library/a]]');
  });
});
