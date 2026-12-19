import { describe, expect, it } from 'vitest';
import { tocGroups } from './chapters.ts';
import type { Piece } from './types.ts';

const ch = (number: number, title: string, summary?: string) => ({ url: `/f/${number}/`, meta: { number, title, summary } }) as unknown as Piece;

describe('目录', () => {
  it('lists whole chapters as one run, by number and title', () => {
    const g = tocGroups([ch(1, '灯灭了'), ch(2, '两栏')]);
    expect(g).toHaveLength(1);
    expect(g[0].title).toBeUndefined();
    expect(g[0].rows.map((r) => [r.num, r.title])).toEqual([['1', '灯灭了'], ['2', '两栏']]);
  });

  it('puts the sections of a split chapter under the chapter’s name from their summary', () => {
    const g = tocGroups([
      ch(1.1, '1.1', '第一章 疯狂投资家 · 第 1 节（共 9 节）'),
      ch(1.2, '1.2', '第一章 疯狂投资家 · 第 2 节（共 9 节）'),
      ch(2.1, '2.1'),
    ]);
    expect(g.map((x) => [x.title, x.total, x.rows.map((r) => r.title)])).toEqual([
      ['第一章 疯狂投资家', 9, ['第 1 节', '第 2 节']],
      ['第 2 章', undefined, ['第 1 节']],
    ]);
  });

  it('keeps a whole chapter between split ones in an untitled run', () => {
    const g = tocGroups([ch(1.1, '1.1'), ch(2, '风暴'), ch(3, '天亮')]);
    expect(g.map((x) => [x.title, x.rows.length])).toEqual([['第 1 章', 1], [undefined, 2]]);
  });
});
