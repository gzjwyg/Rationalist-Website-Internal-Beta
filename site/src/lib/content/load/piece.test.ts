import { describe, expect, it } from 'vitest';
import type { PostHead } from '../post.ts';
import { parsePostHead } from '../post.ts';
import type { Block } from '../types.ts';
import { markPosts } from './piece.ts';

/** Blocks as the loader builds them, from one Markdown block each. */
function load(mds: string[]) {
  const heads = new Map<number, PostHead>();
  const blocks = mds.map((md, i): Block => {
    const head = parsePostHead(md);
    if (head) heads.set(i, head);
    return {
      id: `p-${i + 1}`, n: i + 1, fp: '', zhHtml: md, enHtml: null, zhText: md, enText: '',
      heading: md.startsWith('## ') ? 2 : undefined,
      fn: md.startsWith('[^') ? { label: 'a', n: 1 } : undefined,
      post: head ? (head.narration ? { narration: true } : {}) : undefined,
    };
  });
  const warnings: string[] = [];
  markPosts(blocks, heads, 'dir', { warn: (_: string, m: string) => warnings.push(m), error: () => {} } as never);
  return { blocks, warnings };
}

describe('markPosts', () => {
  it('marks a post with no text as empty, wherever it falls', () => {
    const { blocks, warnings } = load([
      '![凯尔瑟姆](img/a1.jpg) **凯尔瑟姆** · 守序而混乱', '正文',
      '![凯尔瑟姆](img/a2.jpg) **凯尔瑟姆** · 守序而混乱',
      '![林塔曼德](img/a3.jpg) **林塔曼德** · 旁白', '旁白正文',
      '[^a]: 脚注定义不显示在正文里',
      '![凯尔瑟姆](img/a4.jpg) **凯尔瑟姆** · 守序而混乱',
    ]);
    expect(blocks.map((b) => b.post)).toEqual([{}, undefined, { empty: true }, { narration: true }, undefined, undefined, { empty: true }]);
    expect(warnings).toEqual([]);
  });

  it('warns when a character post lost its icon in a thread that shows icons', () => {
    const { warnings } = load([
      '![凯尔瑟姆](img/a1.jpg) **凯尔瑟姆** · 守序而混乱', '正文',
      '**凯尔瑟姆** · 守序而混乱', '正文',
      '**凯尔瑟姆** · 守序而混乱',
      '**埃利泽·尤德科斯基** · 旁白', '旁白正文',
    ]);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/第 3 段：帖头“凯尔瑟姆”没有头像/);
    expect(warnings[1]).toMatch(/第 5 段：帖子只有帖头/);
  });

  it('treats a bold line as text, not as a post', () => {
    const { blocks } = load(['![凯尔瑟姆](img/a1.jpg) **凯尔瑟姆**', '**靠，什么鬼？**']);
    expect(blocks.map((b) => b.post)).toEqual([{}, undefined]);
  });
});
