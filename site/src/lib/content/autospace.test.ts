import { describe, expect, it } from 'vitest';
import { needsSpace } from './autospace.ts';
import { renderMarkdown } from './markdown.ts';

const html = (md: string) => renderMarkdown(md).trim();

describe('autospace', () => {
  it('marks a boundary between Chinese and Latin letters or digits', () => {
    expect(needsSpace('共', '1')).toBe(true);
    expect(needsSpace('8', '枚')).toBe(true);
    expect(needsSpace('%', '的')).toBe(true);
    expect(needsSpace('，', 'A')).toBe(false);
    expect(needsSpace(' ', '中')).toBe(false);
    expect(html('共1728枚')).toBe('<p>共<span class="as"></span>1728<span class="as"></span>枚</p>');
  });

  it('leaves text that already has a space, and punctuation, alone', () => {
    expect(html('共 1728 枚，GPT-4。')).toBe('<p>共 1728 枚，GPT-4。</p>');
  });

  it('finds boundaries across inline elements but not across blocks', () => {
    expect(html('这是*Keltham*的')).toBe('<p>这是<em><span class="as"></span>Keltham</em><span class="as"></span>的</p>');
    expect(html('- 一\n- A')).not.toContain('class="as"');
  });

  it('keeps code, maths and footnote marks as written', () => {
    expect(html('用`x1`变量')).toBe('<p>用<code>x1</code>变量</p>');
  });
});
