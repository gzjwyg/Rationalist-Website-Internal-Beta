import { describe, expect, it } from 'vitest';
import { isPostHead } from './piece.ts';

describe('isPostHead', () => {
  it('recognises a forum post that opens with an icon and a bold name', () => {
    expect(isPostHead('![凯尔瑟姆](img/a1.jpg) **凯尔瑟姆** · 守序而混乱\n\n正文')).toBe(true);
    expect(isPostHead('  ![](img/a1.jpg)**Keltham**')).toBe(true);
  });

  it('leaves figures, bold openings and ordinary paragraphs alone', () => {
    expect(isPostHead('![一张图](img/fig.png)\n\n图注')).toBe(false);
    expect(isPostHead('**注意**：这不是帖子。')).toBe(false);
    expect(isPostHead('正文 ![图](img/a.png) **粗体**')).toBe(false);
  });
});
