import type { Likes, Progress, Saves } from '../state.ts';
import { cards } from '../state.ts';
import type { Card } from '../types.ts';
import { calibCard } from './calib.ts';
import { dirCard } from './dir.ts';
import { drillCard } from './drill.ts';
import { faqCard } from './faq.ts';
import { guideCard } from './guide.ts';
import { labCard } from './lab.ts';
import { pieceCard } from './piece.ts';
import { quoteCard } from './quote.ts';
import { termCard } from './term.ts';

function actions(c: Card, likes: Likes, saves: Saves): string {
  const liked = !!likes[c.id];
  const saved = !!saves[c.id];
  return `<footer class="fc-acts">
    <button type="button" data-act="like" aria-pressed="${liked}" title="赞（L）"><i aria-hidden="true">♥</i><span>${liked ? '已赞' : '赞'}</span></button>
    <button type="button" data-act="save" aria-pressed="${saved}" title="收藏（S）"><i aria-hidden="true">★</i><span>${saved ? '已收藏' : '收藏'}</span></button>
    <button type="button" data-act="share" title="分享"><i aria-hidden="true">↗</i><span>分享</span></button>
    <button type="button" data-act="hide" class="fc-hide" title="不感兴趣"><i aria-hidden="true">✕</i><span>不感兴趣</span></button>
  </footer>`;
}

export function render(c: Card, likes: Likes, saves: Saves, progress: Progress): HTMLElement {
  const el = document.createElement('article');
  el.className = `fc fc-${c.t}`;
  el.dataset.id = c.id;
  el.tabIndex = -1;
  const body =
    c.t === 'piece'
      ? pieceCard(c, progress)
      : c.t === 'quote'
        ? quoteCard(c)
        : c.t === 'term'
          ? termCard(c)
          : c.t === 'calib'
            ? calibCard(c)
            : c.t === 'guide'
              ? guideCard(c)
              : c.t === 'faq'
                ? faqCard(c)
                : c.t === 'dir'
                  ? dirCard(c)
                  : c.t === 'drill'
                    ? drillCard(c)
                    : labCard(c);
  el.innerHTML = body + actions(c, likes, saves);
  cards.set(el, c);
  return el;
}
