import { describe, expect, it } from 'vitest';
import type { Term } from './types.ts';
import { addPage, addTerms, blockQuote, embedTarget, emptyIndex, resolveEmbed, resolveWikilink, rewriteWikilinks } from './wiki.ts';
import { renderMarkdown } from './markdown.ts';
import { plainText } from './blocks.ts';
import { callout } from './rich.ts';

const index = emptyIndex();
addPage(index, {
  key: 'library/noticing-confusion', url: '/library/noticing-confusion/', kind: 'article', title: '察觉你的困惑', titleEn: 'Noticing Confusion',
  zh: ['## 困惑是信号', '当你感到困惑时，说明你的模型出了错。[^a]', '[^a]: 脚注。'], en: ['## Confusion is a signal', 'When you feel confused, your model is wrong.[^a]', '[^a]: A note.'],
});
addPage(index, { key: 'fiction/planecrash', url: '/fiction/planecrash/', kind: 'work', title: '坠机', titleEn: 'Planecrash', zh: [], en: [] });
addPage(index, { key: 'fiction/planecrash/1-2', url: '/fiction/planecrash/1-2/', kind: 'chapter', title: '1.2', titleEn: '', group: '坠机', zh: ['第一段'], en: [] });
addPage(index, { key: 'fiction/other/1-2', url: '/fiction/other/1-2/', kind: 'chapter', title: '1.2', titleEn: '', group: '别的书', zh: ['x'], en: [] });
addTerms(index, [{ id: 'bayes', zh: '贝叶斯', en: 'Bayes', zh_variants: [], en_variants: ["Bayes' theorem"] } as unknown as Term]);

describe('双链', () => {
  it('finds a page by key, slug, title or English title, and names it by its title', () => {
    for (const name of ['library/noticing-confusion', 'noticing-confusion', '察觉你的困惑', 'noticing confusion', '/library/noticing-confusion/'])
      expect(resolveWikilink(name, index)).toMatchObject({ url: '/library/noticing-confusion/', label: '察觉你的困惑' });
  });

  it('links to a paragraph by number or by heading, and says which one', () => {
    expect(resolveWikilink('noticing-confusion#p-2', index)).toMatchObject({ url: '/library/noticing-confusion/#p-2', label: '察觉你的困惑 · 第 2 段', block: 2 });
    expect(resolveWikilink('察觉你的困惑#困惑是信号', index)).toMatchObject({ url: '/library/noticing-confusion/#p-1', label: '察觉你的困惑 · 困惑是信号' });
    expect(resolveWikilink('noticing-confusion#Confusion is a signal|这一节', index)).toMatchObject({ url: '/library/noticing-confusion/#p-1', label: '这一节' });
    expect(resolveWikilink('#p-2', index, 'library/noticing-confusion')).toMatchObject({ label: '第 2 段' });
  });

  it('names a chapter called only by its number after its work, and does not guess between works', () => {
    expect(resolveWikilink('坠机 1.2', index)).toMatchObject({ url: '/fiction/planecrash/1-2/', label: '坠机 1.2' });
    expect(resolveWikilink('坠机', index)).toMatchObject({ url: '/fiction/planecrash/' });
    expect(resolveWikilink('1.2', index)).toHaveProperty('error');
  });

  it('falls back to the glossary', () => {
    expect(resolveWikilink('贝叶斯', index)).toMatchObject({ url: '/glossary/#bayes', label: '贝叶斯' });
    expect(resolveWikilink("bayes' theorem|定理", index)).toMatchObject({ url: '/glossary/#bayes', label: '定理' });
  });

  it('explains what is wrong instead of making a dead link', () => {
    expect(resolveWikilink('不存在的文章', index)).toMatchObject({ error: expect.stringContaining('没有找到') });
    expect(resolveWikilink('noticing-confusion#p-9', index)).toMatchObject({ error: expect.stringContaining('只有 3 段') });
    expect(resolveWikilink('noticing-confusion#没有这节', index)).toMatchObject({ error: expect.stringContaining('没有叫') });
  });

  it('rewrites a block into ordinary links, leaving code alone and reporting problems', () => {
    const problems: string[] = [];
    const md = rewriteWikilinks('见 [[noticing-confusion]] 和 `[[不是链接]]`，以及 [[没有这篇|别的]]。', index, undefined, (m) => problems.push(m));
    expect(md).toBe('见 [察觉你的困惑](/library/noticing-confusion/) 和 `[[不是链接]]`，以及 别的。');
    expect(problems).toHaveLength(1);
  });

  it('reads as plain words', () => {
    expect(plainText('见 [[noticing-confusion|这篇]] 和 [[坠机#p-1]]')).toBe('见 这篇 和 坠机');
  });
});

describe('段落嵌入', () => {
  it('quotes the paragraph in the language of the block, without footnote marks', () => {
    expect(embedTarget(' ![[noticing-confusion#p-2]] ')).toBe('noticing-confusion#p-2');
    expect(embedTarget('见 ![[noticing-confusion#p-2]]')).toBeNull();
    const zh = resolveEmbed('noticing-confusion#p-2', index, 'library/x', 'zh');
    expect(zh).toMatchObject({ markdown: '当你感到困惑时，说明你的模型出了错。', block: 2 });
    expect(resolveEmbed('noticing-confusion#p-2', index, 'library/x', 'en')).toMatchObject({ markdown: 'When you feel confused, your model is wrong.' });
    expect(resolveEmbed('noticing-confusion', index, 'library/x', 'zh')).toHaveProperty('error');
    expect(blockQuote(index.pages.get('library/noticing-confusion')!, 2, 'zh')).toBe('当你感到困惑时，说明你的模型出了错。');
  });

  it('renders as a quote with a link back, and links to a paragraph carry it for the hover card', () => {
    const problems: { level: 'error' | 'warning'; message: string }[] = [];
    const wiki = { index, self: 'library/x', lang: 'zh' as const };
    const html = renderMarkdown('![[noticing-confusion#p-2]]', undefined, undefined, { wiki, problems });
    expect(html).toContain('<figure class="quote-embed"><blockquote><p>当你感到困惑时');
    expect(html).toContain('href="/library/noticing-confusion/#p-2" data-embed>察觉你的困惑 · 第 2 段</a>');
    const link = renderMarkdown('见[[noticing-confusion#p-2]]。', undefined, undefined, { wiki, problems });
    expect(link).toContain('data-quote="当你感到困惑时，说明你的模型出了错。"');
    expect(problems).toEqual([]);
  });
});

describe('提示框', () => {
  it("reads Obsidian's types, titles and fold markers", () => {
    expect(callout('> [!tldr]- 太长不看\n> 正文')).toMatchObject({ kind: 'summary', title: '太长不看', fold: '-', body: '正文' });
    expect(callout('> [!WARNING]\n> 小心')).toMatchObject({ kind: 'warning', label: '注意', fold: '' });
    expect(callout('> [!spoiler] 答案\n> x')).toMatchObject({ kind: 'spoiler', fold: '' });
    expect(callout('> [!whatever]\n> x')).toMatchObject({ kind: 'note', unknown: 'whatever' });
  });

  it('draws a box, or a fold that starts closed or open', () => {
    expect(renderMarkdown('> [!tip]\n> 先读这篇')).toBe('<div class="callout c-tip" role="note"><p class="callout-head"><span class="callout-title">提示</span></p><div class="callout-body"><p>先读这篇</p></div></div>');
    expect(renderMarkdown('> [!note]- 展开看\n> 细节')).toMatch(/^<details class="callout c-note"><summary>/);
    expect(renderMarkdown('> [!note]+ 展开看\n> 细节')).toMatch(/^<details class="callout c-note" open>/);
    expect(plainText('> [!summary] 要点\n> 第一条')).toBe('要点 第一条');
  });
});
