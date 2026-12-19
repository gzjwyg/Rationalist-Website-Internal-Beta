import { describe, expect, it } from 'vitest';
import { charCount, minutesLabel, textEm } from './ui.ts';

describe('charCount', () => {
  it('rounds short texts to hundreds and long ones to 万', () => {
    expect(charCount(30)).toBe('约 100 字');
    expect(charCount(4_830)).toBe('约 4800 字');
    expect(charCount(12_345)).toBe('约 1.2 万字');
    expect(charCount(30_000)).toBe('约 3 万字');
    expect(charCount(330_512)).toBe('约 33 万字');
  });
});

describe('minutesLabel', () => {
  it('says minutes under an hour, then half hours, then whole hours', () => {
    expect(minutesLabel(0)).toBe('约 1 分钟');
    expect(minutesLabel(12)).toBe('约 12 分钟');
    expect(minutesLabel(59)).toBe('约 59 分钟');
    expect(minutesLabel(60)).toBe('约 1 小时');
    expect(minutesLabel(100)).toBe('约 1.5 小时');
    expect(minutesLabel(826)).toBe('约 14 小时');
  });
});

describe('textEm', () => {
  it('counts Han and full-width punctuation as one em, Latin as about half', () => {
    expect(textEm('理性文库')).toBe(4);
    expect(textEm('你好，世界。')).toBe(6);
    expect(textEm('Bayes')).toBe(3);
    expect(textEm('读 Bayes 定理')).toBe(6);
    expect(textEm('')).toBe(0);
  });
});
