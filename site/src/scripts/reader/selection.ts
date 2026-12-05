import { SIGN_IN } from '../../config.ts';
import type { AskContext } from '../../lib/api.ts';
import { copyText, saveSession } from '../store.ts';

import type { ReaderContext } from './context.ts';

export function init(ctx: ReaderContext) {
  const { reader, data: d, url, title, pageUrl, askHref, toast } = ctx;
  // ---- selecting words: a small bar of actions for them, as on Medium, NewsBlur or 微信读书.
  // Within one paragraph; above the selection with a mouse, below it on touch screens (where the
  // system's own menu sits above). The paragraph menu (⋯) offers the same for keyboard users.
  const selBar = document.createElement('div');
  selBar.className = 'sel-bar';
  selBar.setAttribute('role', 'toolbar');
  selBar.setAttribute('aria-label', '选中文字');
  selBar.hidden = true;
  selBar.innerHTML =
    '<button type="button" data-sel="quote">复制引用</button>' +
    (SIGN_IN ? '<button type="button" data-sel="comment">评论</button>' : '') +
    '<button type="button" data-sel="ask">问 AI</button><button type="button" data-sel="report">报告问题</button>';
  reader.append(selBar);
  let picked: { blk: HTMLElement; text: string; lang: 'zh' | 'en' } | null = null;
  const hideBar = () => {
    selBar.hidden = true;
    picked = null;
  };
  const showBar = (touch: boolean) => {
    if (d.kind === 'chapter' && !ctx.menu.hidden) return hideBar();
    const s = getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) return hideBar();
    const range = s.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const el = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement) as HTMLElement | null;
    const blk = el?.closest<HTMLElement>('.blk');
    const text = s.toString().replace(/\s+/g, ' ').trim();
    if (!blk || !reader.contains(blk) || text.length < 2 || text.length > 1000) return hideBar();
    picked = { blk, text, lang: el!.closest('.en') ? 'en' : 'zh' };
    const r = range.getBoundingClientRect();
    selBar.hidden = false;
    const w = selBar.offsetWidth;
    const h = selBar.offsetHeight;
    const vw = document.documentElement.clientWidth;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, vw - w - 8));
    const above = r.top - h - 10;
    const top = !touch && above > 8 ? above : Math.min(r.bottom + 12, innerHeight - h - 8);
    selBar.style.left = `${Math.round(left)}px`;
    selBar.style.top = `${Math.round(top)}px`;
  };
  reader.addEventListener('pointerup', (e) => window.setTimeout(() => showBar(e.pointerType === 'touch'), 10));
  reader.addEventListener('keyup', (e) => e.shiftKey && showBar(false));
  document.addEventListener('selectionchange', () => {
    if (!selBar.hidden && getSelection()?.isCollapsed) hideBar();
  });
  addEventListener('scroll', () => !selBar.hidden && hideBar(), { passive: true });
  selBar.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the selection
  selBar.addEventListener('click', async (e) => {
    const act = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-sel]')?.dataset.sel;
    const p = picked;
    if (!act || !p) return;
    hideBar();
    getSelection()?.removeAllRanges();
    if (act === 'quote') {
      const q = p.lang === 'en' ? `“${p.text}”` : `「${p.text}」`;
      toast((await copyText(`${q}\n——《${title}》，${d.siteName}\n${pageUrl(p.blk.id)}`)) ? '已复制引用' : '复制失败');
    } else if (SIGN_IN && act === 'comment') document.dispatchEvent(new CustomEvent('rw:comment-quote', { detail: { blk: p.blk, quote: p.text } }));
    else if (act === 'ask') {
      const ctx: AskContext = { title, url: `${url}#${p.blk.id}`, block_id: p.blk.id, ...(p.lang === 'en' ? { text_en: p.text } : { text_zh: p.text }) };
      saveSession('ask-context', ctx);
      location.href = askHref;
    } else if (act === 'report') {
      ctx.openReport(p.blk, p.text);
    }
  });

}
