import { copyText } from '../store.ts';

import type { ReaderContext } from './context.ts';
import { $, blockText } from './dom.ts';
import { initChapterPress, positionChapterMenu } from './chapter-press.ts';

export function init(ctx: ReaderContext) {
  const { reader, data: d, title, pageUrl, toast } = ctx;
  // ---- paragraph menu --------------------------------------------------------
  const menu = ctx.menu;
  let current: HTMLElement | null = null;
  let opener: HTMLButtonElement | null = null;
  let language = 'zh';
  menu.classList.add('chapter-actions');

  const closeMenu = ctx.closeMenu = (refocus = false) => {
    if (refocus && !menu.hidden) opener?.focus({preventScroll: true});
    menu.hidden = true;
    opener?.setAttribute('aria-expanded', 'false');
    opener = null;
  };
  // Arrow keys, Home and End move through the menu; Tab leaves it.
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not([hidden])')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const go = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
    if (go !== undefined) {
      e.preventDefault();
      items[(go + items.length) % items.length].focus();
    } else if (e.key === 'Tab') closeMenu();
  });

  function showChapter(block: HTMLElement, point: {x: number; y: number}, lang: string) {
    const button = $<HTMLButtonElement>('.blk-menu-key, .blk-act', block);
    if (!button) return;
    closeMenu();
    current = block;
    opener = button;
    language = lang;
    button.setAttribute('aria-expanded', 'true');
    // 标记这段有问题 and 校对这段 (added by the beta's proofreading script) need Chinese text.
    const translated = !!block.querySelector(':scope > .zh')?.textContent?.trim();
    menu.querySelectorAll<HTMLButtonElement>('[data-act="proof"], [data-act="flag"]').forEach((b) => (b.hidden = !translated));
    positionChapterMenu(menu, point);
    menu.querySelector<HTMLButtonElement>('button')?.focus({preventScroll: true});
  }
  initChapterPress(reader, menu, showChapter, closeMenu);

  reader.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.blk-act, .blk-menu-key');
    if (!btn) return;
    e.stopPropagation();
    if (opener === btn) return closeMenu();
    const block = btn.closest<HTMLElement>('.blk')!;
    const r = btn.getBoundingClientRect();
    showChapter(block, {x: r.left, y: Math.max(12, Math.min(r.bottom, innerHeight - 12))}, 'zh');
  });

  menu.addEventListener('click', async (e) => {
    const act = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]')?.dataset.act;
    const blk = current;
    closeMenu(true);
    if (!act || !blk) return;
    const zh = blockText(blk, 'zh');
    const en = blockText(blk, 'en');
    if (act === 'proof') {
      blk.dispatchEvent(new CustomEvent('reader:proofread', {bubbles: true}));
    } else if (act === 'flag') {
      blk.dispatchEvent(new CustomEvent('reader:flag', {bubbles: true}));
    } else if (act === 'link') {
      history.replaceState(null, '', `#${blk.id}`);
      toast((await copyText(pageUrl(blk.id))) ? '已复制段落链接' : '复制失败');
    } else if (act === 'quote') {
      const text = `「${zh || en}」\n——《${title}》，${d.siteName}\n${pageUrl(blk.id)}`;
      toast((await copyText(text)) ? '已复制引用' : '复制失败');
    } else if (act === 'select') {
      const target = [language, 'zh', 'en'].map(lang => $<HTMLElement>(`:scope > .${lang}`, blk))
        .find(el => el && el.getClientRects().length);
      const selection = window.getSelection();
      if (target && selection) {
        const range = document.createRange();
        range.selectNodeContents(target);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    } else if (act === 'card') ctx.openShare(zh, en);
  });

  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target as Node)) closeMenu();
  });
}
