// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetSearch, markFirst, matchTerms, recentSearches, rememberSearch } from './search.ts';

const term = (id: string, zh: string, en: string, extra: Partial<{ zh_variants: string[]; en_variants: string[]; note: string }> = {}) => ({
  id, zh, en, zh_variants: [], en_variants: [], zh_avoid: [], ...extra,
});

describe('matchTerms', () => {
  const list = [
    term('bayes', '贝叶斯定理', "Bayes' theorem"),
    term('update', '更新', 'Bayesian updating', { zh_variants: ['贝叶斯更新'] }),
    term('prior', '先验', 'prior', { note: '在看到证据之前的概率' }),
  ];

  it('ranks exact names, then prefixes, then substrings, then notes', () => {
    expect(matchTerms(list, '先验').map((t) => t.id)).toEqual(['prior']);
    expect(matchTerms(list, '贝叶斯').map((t) => t.id)).toEqual(['bayes', 'update']);
    expect(matchTerms(list, 'bayes').map((t) => t.id)).toEqual(['bayes', 'update']);
    expect(matchTerms(list, '证据').map((t) => t.id)).toEqual(['prior']);
    expect(matchTerms(list, '贝叶斯', 1)).toHaveLength(1);
  });
});

describe('markFirst', () => {
  it('escapes the text and marks the first match, ignoring case', () => {
    expect(markFirst('Bayes <rule>', 'bayes')).toBe('<mark>Bayes</mark> &lt;rule&gt;');
    expect(markFirst('a < b', '<')).toBe('a <mark>&lt;</mark> b');
    expect(markFirst('先验', '后验')).toBe('先验');
    expect(markFirst('先验', '')).toBe('先验');
  });
});

describe('recent searches', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the five newest distinct queries, newest first', () => {
    for (const q of ['一', '二', '三', '二', '四', '五', '六', '  ']) rememberSearch(q);
    expect(recentSearches()).toEqual(['六', '五', '四', '二', '三']);
  });

  it('forgets one query or all of them', () => {
    rememberSearch('一');
    rememberSearch('二');
    forgetSearch('一');
    expect(recentSearches()).toEqual(['二']);
    forgetSearch();
    expect(recentSearches()).toEqual([]);
  });

  it('ignores whatever else is stored under the key', () => {
    localStorage.setItem('rw:recent-searches', '{"not":"a list"}');
    expect(recentSearches()).toEqual([]);
  });
});
