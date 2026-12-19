import { describe, expect, it } from 'vitest';
import { chapterName, nextSteps } from './next.ts';
import type { Guide, Piece, SiteData, Work } from './types.ts';

const piece = (key: string, kind: Piece['kind'], meta: Partial<Piece['meta']> = {}) =>
  ({ key, url: `/${key}/`, kind, zhChars: 800, example: false, meta: { title: key, topics: [], ...meta } }) as unknown as Piece;

const c1 = piece('fiction/pc/1-1', 'chapter', { title: '1.1', number: 1.1, summary: '第一章 · 第 1 节' });
const c2 = piece('fiction/pc/1-2', 'chapter', { title: '1.2', number: 1.2, summary: '第一章 · 第 2 节' });
const work = { slug: 'pc', url: '/fiction/pc/', meta: { title: '坠机', status: 'ongoing' }, chapters: [c1, c2] } as unknown as Work;
const a = piece('library/a', 'article', { title: '甲', topics: ['思维工具'], section: 'daily', published: '2026-10-01' });
const b = piece('library/b', 'article', { title: '乙', topics: ['思维工具', '偏误'], section: 'daily', published: '2026-10-05' });
const c = piece('library/c', 'article', { title: '丙', topics: ['AI 安全'], section: 'ai' });
const d = piece('library/d', 'article', { title: '丁', topics: ['思维工具'], section: 'daily', published: '2026-10-09' });
const guide = {
  title: '入门',
  url: '/guides/g/',
  items: [
    { ref: 'library/a', url: '/library/a/', title: '甲', note: '先读这篇。', pieceKey: 'library/a', kindLabel: '文章', external: false },
    { ref: 'library/b', url: '/library/b/', title: '乙', note: '再读这篇。', pieceKey: 'library/b', kindLabel: '文章', external: false },
    { ref: 'fiction/pc', url: '/fiction/pc/', title: '坠机', note: '一个故事。', kindLabel: '小说', external: false },
  ],
} as unknown as Guide;
const data = {
  articles: [a, b, c, d],
  works: [work],
  shows: [],
  guides: [guide],
  pieces: new Map([a, b, c, d, c1, c2].map((p) => [p.key, p])),
} as unknown as SiteData;

describe('读完之后', () => {
  it('offers the next section of a split chapter, named by its summary, and the way back', () => {
    const s = nextSteps(c1, data);
    expect(s.primary).toMatchObject({ href: '/fiction/pc/1-2/', label: '下一节', title: '1.2', sub: '第一章 · 第 2 节' });
    expect(s.prev).toBeUndefined();
    expect(s.up).toEqual({ href: '/fiction/pc/', label: '目录' });
    expect(s.caughtUp).toBeUndefined();
  });

  it('says when the newest translated section is reached, and picks up the guide that includes the work', () => {
    const s = nextSteps(c2, data);
    expect(s.prev).toMatchObject({ href: '/fiction/pc/1-1/', label: '上一节' });
    expect(s.caughtUp).toEqual({ work: '坠机', complete: false, unit: '节', feed: '/fiction/pc/rss.xml' });
    expect(s.guides).toEqual([{ title: '入门', url: '/guides/g/', at: 3, total: 3, next: undefined }]);
    expect(s.primary).toBeUndefined();
  });

  it('makes the guide’s next stop the step after an article, with the guide’s note', () => {
    const s = nextSteps(a, data);
    expect(s.guides[0]).toMatchObject({ at: 1, total: 3 });
    expect(s.primary).toMatchObject({ href: '/library/b/', label: '路线下一篇', title: '乙', sub: '再读这篇。', meta: '文章 · 约 2 分钟' });
  });

  it('lists related articles by shared topics, newest first, without the guide’s next stop', () => {
    expect(nextSteps(a, data).related.map((r) => r.title)).toEqual(['丁']);
    expect(nextSteps(d, data).related.map((r) => r.title)).toEqual(['乙', '甲']);
    expect(nextSteps(c, data).related).toEqual([]);
  });

  it('names bare-number chapters with their work', () => {
    expect(chapterName(c2, '坠机')).toBe('坠机 1.2');
    expect(chapterName(piece('fiction/x/3', 'chapter', { title: '风暴', number: 3 }))).toBe('第 3 章 风暴');
  });
});
