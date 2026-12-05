import { SIGN_IN } from '../../config.ts';
import type { AskContext } from '../../lib/api.ts';
import { copyText, saveSession } from '../store.ts';

import type { ReaderContext } from './context.ts';
import { $, blockText, placeBelow } from './dom.ts';
import { initChapterPress, positionChapterMenu } from './chapter-press.ts';

export function init(ctx: ReaderContext) {
  const { reader, data: d, url, title, pageUrl, askHref, toast } = ctx;
  // ---- paragraph menu --------------------------------------------------------
  const menu = ctx.menu;
  let current: HTMLElement | null = null;
  let opener: HTMLButtonElement | null = null;
  let language = 'zh';
  const chapter = d.kind === 'chapter';
  menu.classList.toggle('chapter-actions', chapter);

  const closeMenu = ctx.closeMenu = (refocus = false) => {
    if (refocus && !menu.hidden) opener?.focus({preventScroll: true});
    menu.hidden = true;
    opener?.setAttribute('aria-expanded', 'false');
    opener = null;
  };
  // Arrow keys, Home and End move through the menu; Tab leaves it.
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll<HTMLButtonElement>('[role=menuitem]')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const go = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
    if (go !== undefined) {
      e.preventDefault();
      items[(go + items.length) % items.length].focus();
    } else if (e.key === 'Tab') closeMenu();
  });

  function showChapter(block: HTMLElement, point: {x: number; y: number}, lang: string) {
    const button = $<HTMLButtonElement>('.blk-menu-key', block);
    if (!button) return;
    closeMenu();
    current = block;
    opener = button;
    language = lang;
    button.setAttribute('aria-expanded', 'true');
    positionChapterMenu(menu, point);
    menu.querySelector<HTMLButtonElement>('button')?.focus({preventScroll: true});
  }
  if (chapter) initChapterPress(reader, menu, showChapter, closeMenu);

  reader.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.blk-act, .blk-menu-key');
    if (!btn) return;
    e.stopPropagation();
    if (opener === btn) return closeMenu();
    if (chapter) {
      const block = btn.closest<HTMLElement>('.blk')!;
      const r = block.getBoundingClientRect();
      showChapter(block, {x: r.left + 8, y: Math.max(12, Math.min(r.top + 12, innerHeight - 12))}, 'zh');
      return;
    }
    closeMenu();
    current = btn.closest<HTMLElement>('.blk');
    opener = btn;
    btn.setAttribute('aria-expanded', 'true');
    placeBelow(menu, btn, true);
    menu.querySelector<HTMLButtonElement>('button')?.focus();
  });

  menu.addEventListener('click', async (e) => {
    const act = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]')?.dataset.act;
    const blk = current;
    closeMenu(true);
    if (!act || !blk) return;
    const zh = blockText(blk, 'zh');
    const en = blockText(blk, 'en');
    if (act === 'link') {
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
    else if (act === 'ask') {
      const ctx: AskContext = { title, url: `${url}#${blk.id}`, block_id: blk.id, text_zh: zh, text_en: en };
      saveSession('ask-context', ctx);
      location.href = askHref;
    } else if (act === 'report') ctx.openReport(blk);
    else if (SIGN_IN && act === 'comment') document.dispatchEvent(new CustomEvent('rw:comment-block', { detail: blk }));
  });

  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target as Node)) closeMenu();
  });

  // Page-level "问 AI" button: carry the page as context.
  $<HTMLAnchorElement>('[data-ask-page]', reader)?.addEventListener('click', () => {
    saveSession('ask-context', { title, url } satisfies AskContext);
  });

}
