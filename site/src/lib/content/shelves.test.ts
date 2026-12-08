import { describe, expect, it } from 'vitest';
import { inferSection } from './shelves.ts';

describe('inferSection', () => {
  it('puts articles about AI under AI 相关', () => {
    for (const topic of ['AI 安全', 'AI', 'AI Risk', 'AGI', 'Language Models (LLMs)', '人工智能', '价值对齐', 'Machine Learning', 'Interpretability (ML & AI)'])
      expect(inferSection([topic]), topic).toBe('ai');
    expect(inferSection(['思维工具', 'AI 安全'])).toBe('ai');
  });

  it('puts everything else under 日常, words that merely contain "ai" included', () => {
    for (const topic of ['思维工具', '认知偏误', 'Rationality', 'Training', 'Fairness', 'Practical', 'Explaining'])
      expect(inferSection([topic]), topic).toBe('daily');
    expect(inferSection([])).toBe('daily');
  });
});
