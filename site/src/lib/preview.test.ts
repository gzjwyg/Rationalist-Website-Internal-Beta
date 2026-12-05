import { describe, expect, it } from 'vitest';
import { excerptOf, previewPath } from './preview.ts';
import type { Piece } from './content/types.ts';

const piece = (blocks: object[]) => ({ blocks } as Piece);

describe('public link excerpts', () => {
  it('keeps bilingual body text and leaves out headings, notes, figures and hidden content', () => {
    expect(excerptOf(piece([
      { heading: true, zhText: 'Heading' }, { fn: true, zhText: 'Note' }, { fig: true, zhText: 'Figure' },
      { zhHtml: '<details>hidden</details>', zhText: 'Hidden' },
      { zhHtml: '<div class="embed">embed</div>', zhText: 'Embed' },
      { zhHtml: '<table>data</table>', zhText: 'Table' },
      { zhHtml: '<p>译文</p>', zhText: '  译文  ', enText: 'English' },
      { enHtml: '<p>Source only</p>', enText: 'Source only' },
    ]))).toEqual(['译文', 'Source only']);
  });

  it('cuts at a complete sentence and marks a truncated opening', () => {
    expect(excerptOf(piece([{ enHtml: '<p>text</p>', enText: 'Alpha is true. Beta is a longer sentence.' }]), 20))
      .toEqual(['Alpha is true.…']);
    expect(excerptOf(piece([{ zhHtml: '<p>x</p>', zhText: '一二三四五六七八九十' }]), 4)).toEqual(['一二三四…']);
  });

  it('maps page paths to the static preview files', () => {
    expect(previewPath('/library/a/')).toBe('/data/preview/library/a.json');
    expect(previewPath('fiction/book/1')).toBe('/data/preview/fiction/book/1.json');
  });
});
