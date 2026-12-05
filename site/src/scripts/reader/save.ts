import { load, save } from '../store.ts';

import type { ReaderContext } from './context.ts';
import { $ } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { reader, data: d, url, title, toast } = ctx;
  // ---- 收藏: the same entry as saving this piece's card in the feed, listed on /me/ ----------
  const saveBtn = $<HTMLButtonElement>('[data-save-piece]', reader);
  if (saveBtn && d.key) {
    const id = `p:${d.key}`;
    type Saves = Record<string, { t: string; title: string; url: string; at: number }>;
    const paint = (on: boolean) => {
      saveBtn.setAttribute('aria-pressed', String(on));
      saveBtn.textContent = on ? '★ 已收藏' : '☆ 收藏';
    };
    paint(!!load<Saves>('feed:saves', {})[id]);
    saveBtn.addEventListener('click', () => {
      const saves = load<Saves>('feed:saves', {});
      const on = !saves[id];
      if (on) saves[id] = { t: 'piece', title, url, at: Date.now() };
      else delete saves[id];
      save('feed:saves', saves);
      paint(on);
      toast(on ? '已收藏，在「我的进度」里能找到' : '已取消收藏');
    });
  } else saveBtn?.remove();

}
