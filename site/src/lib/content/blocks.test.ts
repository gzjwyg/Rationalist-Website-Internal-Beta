import { describe, expect, it } from 'vitest';
import { splitBlocks } from './blocks.ts';

describe('adjacent footnotes', () => {
  it('separates definitions and keeps indented continuation lines', () => {
    expect(splitBlocks('正文[^1][^2]\n[^1]: 甲\n    继续\n[^2]: 乙'))
      .toEqual(['正文[^1][^2]', '[^1]: 甲\n    继续', '[^2]: 乙']);
  });

  it('keeps examples in fenced code together', () => {
    const code = '~~~md\n[^1]: 一\n[^2]: 二\n~~~';
    expect(splitBlocks(code)).toEqual([code]);
  });
});
