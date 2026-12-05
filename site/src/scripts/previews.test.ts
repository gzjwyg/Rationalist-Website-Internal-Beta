// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { lessWrongCard, targetOf, titleFromSlug } from './preview.ts';
import { prefetchable } from './prefetch.ts';

const here = new URL('https://library.example.test/library/current/');
function link(href: string, container = 'div') {
  const parent = document.createElement(container);
  const a = document.createElement('a');
  a.setAttribute('href', href);
  parent.append(a);
  return a;
}

describe('preview eligibility', () => {
  it('recognises another local piece, but excludes the current page, cards and navigation', () => {
    expect(targetOf(link('/library/other'), here)).toEqual({ kind: 'piece', path: '/library/other/' });
    expect(targetOf(link('/library/current/#p-2'), here)).toBeNull();
    const card = link('/library/other'); card.classList.add('card');
    expect(targetOf(card, here)).toBeNull();
    const nav = link('/library/other'); nav.parentElement!.classList.add('site-header');
    expect(targetOf(nav, here)).toBeNull();
    expect(targetOf(link('https://unrelated.example.test/posts/abc'), here)).toBeNull();
  });

  it('recognises the supported original sites and normalises GreaterWrong attribution', () => {
    const href = 'https://www.greaterwrong.com/posts/AbCd/a-small-idea';
    expect(targetOf(link(href), here)).toEqual({ kind: 'lw', href, host: 'lesswrong.com', slug: 'a-small-idea' });
    expect(targetOf(link('https://www.lesswrong.com/about'), here)).toBeNull();
    expect(targetOf(link('javascript:alert(1)'), here)).toBeNull();
  });

  it('links an untranslated original without offering features this site does not have', () => {
    const card = lessWrongCard({ kind: 'lw', href: 'https://www.lesswrong.com/posts/abc/example', host: 'lesswrong.com', slug: 'example' });
    expect(card).toContain('打开原文');
    expect(card).not.toMatch(/\/requests\/|积分|提议翻译/);
  });

  it('makes readable titles without failing on a malformed URL escape', () => {
    expect(titleFromSlug('a-theory-of-the-world')).toBe('A Theory of the World');
    expect(titleFromSlug('noticing_%E5%9B%B0%E6%83%91')).toBe('Noticing 困惑');
    expect(titleFromSlug('broken-%escape')).toBe('Broken %escape');
  });
});

describe('prefetch safety', () => {
  it('allows another same-origin page', () => {
    expect(prefetchable(link('/library/other/?source=x#p-1'), here)).toBe('/library/other/');
  });

  it.each(['/api/me', '/account/login', '/media/audio', '/data/items.json', '/vendor/app.js', '/download.PDF', 'https://other.example.test/page', '/library/current/#p-2'])
    ('does not prefetch private, large, external or current resources: %s', href => {
      expect(prefetchable(link(href), here)).toBeNull();
    });

  it('respects downloads, new tabs and an ancestor opting out', () => {
    const download = link('/library/other/'); download.setAttribute('download', '');
    expect(prefetchable(download, here)).toBeNull();
    const tab = link('/library/other/'); tab.target = '_blank';
    expect(prefetchable(tab, here)).toBeNull();
    const excluded = link('/library/other/'); excluded.parentElement!.setAttribute('data-no-prefetch', '');
    expect(prefetchable(excluded, here)).toBeNull();
  });
});
