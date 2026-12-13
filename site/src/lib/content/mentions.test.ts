import { expect, test } from 'vitest';
import { buildMatcher, renderMarkdown } from './markdown.ts';
import type { Term } from './types.ts';
import { readFileSync } from 'node:fs';

const policy = JSON.parse(readFileSync(new URL('../../../../glossary/mentions.json', import.meta.url), 'utf8'));
function term(id: string, zh: string, zh_variants: string[] = []): Term {
  return { id, zh, zh_variants, zh_avoid: [], highlight: true, highlight_zh: policy[id],
    en: id, en_variants: [], kind: 'term', status: 'proposed', see_also: [], file: 'fixture' };
}
function render(text: string, terms: Term[]) {
  return renderMarkdown(text, buildMatcher(terms, 'zh'), { used: new Set(), seen: new Set() });
}
test('common words stay plain without consuming the first specific occurrence', () => {
  const html = render('合理性与理性。认知理性。起飞、AI 起飞。更新。贝叶斯更新。贝叶斯更新。', [
    term('rationality','理性'), term('epistemic-rationality','认知理性'),
    term('ai-takeoff','AI 起飞',['起飞']), term('bayesian-update','更新'),
  ]);
  expect(html).toContain('合理性与理性。');
  expect(html.match(/data-term=/g)).toHaveLength(3);
  expect(html).toContain('>贝叶斯更新</span>');
  expect(html).toContain('>AI 起飞</span>');
});
test('explicit links, ambiguous aliases and embedded acronyms stay intact', () => {
  const html = render('[理性](/glossary/rationality/) 对齐 OpenAI对齐 FDTs 共有', [
    term('rationality','理性'), term('ai-alignment','AI 对齐',['对齐']),
    term('fdt','FDT'), term('one','共有'), term('two','共有'),
  ]);
  expect(html).not.toContain('data-term=');
  expect(html).toContain('href="/glossary/rationality/"');
});
