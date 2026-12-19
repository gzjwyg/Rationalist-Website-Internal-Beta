import { copyText } from '../store.ts';

import type { ReaderContext } from './context.ts';
import { $, blockN, blockText } from './dom.ts';
import { initChapterPress, positionChapterMenu } from './chapter-press.ts';

export function init(ctx: ReaderContext) {
  const { reader, data: d, title, pageUrl, toast } = ctx;
  // ---- paragraph menu --------------------------------------------------------
  const menu = ctx.menu;
  let current: HTMLElement | null = null;
  let opener: HTMLButtonElement | null = null;
  let language = 'zh';
  menu.classList.add('chapter-actions');

  // One button opens the menu for whichever paragraph it sits in (Reader.astro #blk-key). It goes to
  // the paragraph under the mouse, the one tapped, or, when it is not in use, the one being read; on
  // the keyboard it is a single tab stop, and the arrow keys walk it from paragraph to paragraph.
  const key = $<HTMLButtonElement>('#blk-key')!;
  const paragraphs = ctx.blocks.filter((b) => !b.classList.contains('fn-blk'));
  const place = (block: HTMLElement | undefined) => {
    if (!block || key.parentElement === block || !menu.hidden) return;
    block.append(key);
    key.setAttribute('aria-label', `第 ${blockN(block)} 段：更多操作`);
  };
  key.hidden = !paragraphs.length;
  place(paragraphs[0]);
  reader.addEventListener('pointerover', (e) => {
    if ((e as PointerEvent).pointerType === 'mouse') place((e.target as Element).closest<HTMLElement>('.blk:not(.fn-blk)') ?? undefined);
  });
  // A tap on a paragraph's text shows the button there (touch screens have no hover).
  reader.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('a, button, .term, summary') || !window.getSelection()?.isCollapsed) return;
    const block = t.closest<HTMLElement>('.blk:not(.fn-blk)');
    if (!block) return;
    place(block);
    key.classList.add('shown');
  });
  let pause = 0;
  window.addEventListener('scroll', () => {
    clearTimeout(pause);
    pause = window.setTimeout(() => {
      key.classList.remove('shown');
      if (document.activeElement !== key && !key.parentElement?.matches(':hover')) place(ctx.blockBelow(innerHeight * 0.3));
    }, 200);
  }, {passive: true});
  key.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    let i = paragraphs.indexOf(key.parentElement as HTMLElement) + step;
    while (paragraphs[i] && !paragraphs[i].getClientRects().length) i += step; // skip closed transcript parts
    if (!paragraphs[i]) return;
    place(paragraphs[i]);
    key.focus({preventScroll: true});
    paragraphs[i].scrollIntoView({block: 'nearest'});
  });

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
    closeMenu();
    place(block);
    const button = key;
    current = block;
    opener = button;
    language = lang;
    button.setAttribute('aria-expanded', 'true');
    // The proofreading action needs Chinese text.
    const translated = !!block.querySelector(':scope > .zh')?.textContent?.trim();
    menu.querySelectorAll<HTMLButtonElement>('[data-act="proof"]').forEach((b) => (b.hidden = !translated));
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
