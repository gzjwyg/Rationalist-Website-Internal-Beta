// How the library and the fiction shelf are divided (docs/CONTENT_FORMAT.md, 分类).
//
// Articles: AI 相关 or 日常. An article's meta.yaml may say `section: ai | daily`; otherwise its
// topics decide, by AI_TOPIC below. The beta gateway applies the same rule to archive
// translations (gateway/server.py AI_TOPIC): keep the two patterns in step.
//
// Novels: 短篇, 中篇 or 长篇, set in work.yaml as `length: short | medium | long` from the length of
// the whole original work, which a partial translation cannot tell. The limits follow the usual
// Chinese ones, counted in Chinese characters of a full translation.

export type Section = 'ai' | 'daily';
export const SECTIONS: readonly Section[] = ['ai', 'daily'];

export const SECTION_LABEL: Record<Section, string> = { ai: 'AI 相关', daily: '日常' };
export const SECTION_NOTE: Record<Section, string> = {
  ai: 'AI 安全、对齐和 AI 将怎样改变世界',
  daily: '思考、决策和生活里用得上的理性方法',
};

/** A topic about AI: the word AI or AGI on its own, or a few names for the field. */
export const AI_TOPIC = /(^|[^a-z])(ai|agi|llms?)([^a-z]|$)|人工智能|机器学习|超级智能|对齐|alignment|machine learning|superintelligence|interpretability/i;

export function inferSection(topics: string[]): Section {
  return topics.some((t) => AI_TOPIC.test(t)) ? 'ai' : 'daily';
}

export type WorkLength = 'short' | 'medium' | 'long';
export const WORK_LENGTHS: readonly WorkLength[] = ['short', 'medium', 'long'];

export const LENGTH_LABEL: Record<WorkLength, string> = { short: '短篇', medium: '中篇', long: '长篇' };
export const LENGTH_NOTE: Record<WorkLength, string> = {
  short: '3 万字以内，一两次读完',
  medium: '3 万到 10 万字，几个晚上读完',
  long: '10 万字以上，适合长期追读',
};

/** The most Chinese characters a work of each length holds (英文原作约折合 2 万 / 6 万词). */
export const LENGTH_LIMIT: Record<WorkLength, number> = { short: 30_000, medium: 100_000, long: Infinity };
