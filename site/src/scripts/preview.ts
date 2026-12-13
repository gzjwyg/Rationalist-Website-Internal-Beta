// Link previews, as on LessWrong: rest the pointer on a link to another piece (in an article, a
// guide, a list, the pager) and a card shows what it is (title, byline, length), its summary and
// its opening, and whether this reader has read it. A LessWrong post we have not translated gets a
// card that says so, with a link to the original. A link to one paragraph (`#p-12`, as `[[目标#p-12]]`
// writes it) shows that paragraph instead of the opening, as Obsidian's block previews do; the build
// puts the paragraph on the link (data-quote, lib/content/rich.ts).
//
// Only where there is a pointer that can hover; on touch screens a tap simply follows the link.
// Keyboard focus shows the card too, Escape hides it. Cards (the library's article cards) already
// show title and summary and are not previewed. Data: /data/preview/<path>.json (lib/preview.ts).

import type { PiecePreview } from '../lib/preview.ts';
import { previewPath } from '../lib/preview.ts';
import { minutesLabel } from '../lib/ui.ts';
import { escapeHtml as esc, getProgress, isRead } from './store.ts';

const SHOW_AFTER = 300;
const HIDE_AFTER = 250;
const PIECE = /^\/(library\/[^/]+|fiction\/[^/]+\/[^/]+|podcasts\/[^/]+\/[^/]+)\/?$/;
const LW_HOSTS = new Set(['lesswrong.com', 'greaterwrong.com', 'alignmentforum.org']);
const LW_POST = /^\/(?:s\/[^/]+\/)?p(?:osts)?\/([A-Za-z0-9]+)(?:\/([^/?#]+))?/;
/** Where a link is not previewed: inside a preview, navigation, contents, article cards. */
const SKIP = '.lw-preview, [data-no-preview], .site-header, .site-footer, .toc, .toc-pop, .side-toc, .crumbs, .menu, .popover';

export type Target = { kind: 'piece'; path: string } | { kind: 'lw'; href: string; host: string; slug: string };

/** What a link points at, if it is something a preview can show. */
export function targetOf(a: HTMLAnchorElement, here: Location | URL = location): Target | null {
  if (a.classList.contains('card') || a.closest(SKIP)) return null;
  let u: URL;
  try {
    u = new URL(a.getAttribute('href') ?? '', here.href);
  } catch {
    return null;
  }
  if (u.origin === here.origin) {
    if (u.pathname.replace(/\/+$/, '') === here.pathname.replace(/\/+$/, '')) return null;
    const m = u.pathname.match(PIECE);
    return m ? { kind: 'piece', path: `/${m[1]}/` } : null;
  }
  const host = u.hostname.replace(/^www\./, '');
  if (!LW_HOSTS.has(host)) return null;
  const m = u.pathname.match(LW_POST);
  return m ? { kind: 'lw', href: u.href, host: host === 'greaterwrong.com' ? 'lesswrong.com' : host, slug: m[2] ?? '' } : null;
}

/** "noticing-confusion" → "Noticing Confusion": a readable title for a post we only have a link to. */
export function titleFromSlug(slug: string): string {
  const small = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'is', 'of', 'on', 'or', 'the', 'to', 'vs', 'with']);
  let words: string[];
  try {
    words = decodeURIComponent(slug).split(/[-_]+/).filter(Boolean);
  } catch {
    words = slug.split(/[-_]+/).filter(Boolean);
  }
  return words.map((w, i) => (i > 0 && small.has(w.toLowerCase()) ? w.toLowerCase() : w[0]!.toUpperCase() + w.slice(1))).join(' ');
}

const cache = new Map<string, Promise<PiecePreview | null>>();
function fetchPreview(path: string): Promise<PiecePreview | null> {
  let p = cache.get(path);
  if (!p) {
    // Same-origin credentials, like every other data file: the beta gateway serves pages only to
    // signed-in readers, and without its cookie the preview data was a 404 and no card ever opened.
    p = fetch(previewPath(path), { credentials: 'same-origin' })
      .then((r) => (r.ok ? (r.json() as Promise<PiecePreview>) : null))
      .then((v) => (v && v.v === 1 ? v : null))
      .catch(() => null);
    cache.set(path, p);
  }
  return p;
}

function kindLine(p: PiecePreview): string {
  if (p.kind === 'chapter') return `${p.group ?? '小说'}${p.number !== undefined ? ` 第 ${p.number} 章` : ''}`;
  if (p.kind === 'episode') return p.group ?? '播客';
  return '文章';
}

function readLine(p: PiecePreview): string {
  if (isRead(p.url)) return '<span class="pv-read done">已读完</span>';
  const g = getProgress(p.url);
  if (g && g.total > 0 && g.block > 0) return `<span class="pv-read">读到 ${Math.min(99, Math.round((g.block / g.total) * 100))}%</span>`;
  return '';
}

export function pieceCard(p: PiecePreview, quote?: { n: number; text: string; href: string }): string {
  const meta = [
    `<span>${esc(kindLine(p))}</span>`,
    p.author ? `<span>${esc(p.author)}</span>` : '',
    p.minutes ? `<span>${minutesLabel(p.minutes)}</span>` : '',
  ].join('');
  const opening = quote
    ? `<div class="pv-ex pv-quote"><p class="pv-at">第 ${quote.n} 段</p><p>${esc(quote.text)}</p></div>`
    : p.excerpt.length
      ? `<div class="pv-ex">${p.excerpt.map((t) => `<p>${esc(t)}</p>`).join('')}</div>`
      : '';
  return (
    `<div class="pv-meta">${meta}</div>` +
    `<p class="pv-title">${esc(p.title)}</p>` +
    (p.titleEn ? `<p class="pv-en" lang="en">${esc(p.titleEn)}</p>` : '') +
    (p.summary && !quote ? `<p class="pv-sum">${esc(p.summary)}</p>` : '') +
    opening +
    `<div class="pv-foot">${readLine(p)}<a class="pv-go" href="${esc(quote?.href ?? p.url)}">${quote ? '读这一段' : '阅读'}</a></div>`
  );
}

export function lessWrongCard(t: Extract<Target, { kind: 'lw' }>): string {
  const title = t.slug ? titleFromSlug(t.slug) : '';
  return (
    `<div class="pv-meta"><span>${t.host === 'alignmentforum.org' ? 'AI Alignment Forum' : 'LessWrong'} 原文</span><span>本站还没有译文</span></div>` +
    (title ? `<p class="pv-title" lang="en">${esc(title)}</p>` : '') +
    `<div class="pv-foot"><a class="pv-go" href="${esc(t.href)}" target="_blank" rel="noopener">打开原文 ↗</a></div>`
  );
}

export function initPreviews(): void {
  const canHover = matchMedia('(hover: hover) and (pointer: fine)');
  const card = document.createElement('aside');
  card.className = 'lw-preview';
  card.id = 'link-preview';
  card.setAttribute('aria-label', '链接预览');
  card.hidden = true;
  document.body.append(card);

  let anchor: HTMLAnchorElement | null = null;
  let showTimer = 0;
  let hideTimer = 0;
  let token = 0;

  const hide = () => {
    window.clearTimeout(showTimer);
    window.clearTimeout(hideTimer);
    token++;
    card.hidden = true;
    anchor?.removeAttribute('aria-describedby');
    anchor = null;
  };

  /** Below the link when it fits, else above; inside the window, 16 px from its edges. */
  const place = (a: HTMLAnchorElement, x?: number) => {
    const rects = [...a.getClientRects()];
    const r = (x !== undefined && rects.find((q) => x >= q.left - 2 && x <= q.right + 2)) || rects[0] || a.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    card.style.left = '0px';
    card.style.top = '0px';
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const left = Math.max(16, Math.min((x ?? r.left) - 24, vw - w - 16));
    const below = r.bottom + 8;
    const top = below + h <= vh - 8 || r.top - 8 - h < 8 ? below : r.top - 8 - h;
    card.style.left = `${left}px`;
    card.style.top = `${Math.max(8, top)}px`;
  };

  const open = async (a: HTMLAnchorElement, t: Target, x?: number) => {
    const mine = ++token;
    let html: string;
    if (t.kind === 'lw') html = lessWrongCard(t);
    else {
      const p = await fetchPreview(t.path);
      if (!p || mine !== token) return;
      const q = a.dataset.quote;
      html = pieceCard(p, q ? { n: Number(a.dataset.quoteN), text: q, href: a.getAttribute('href') ?? p.url } : undefined);
    }
    if (mine !== token || !a.isConnected) return;
    card.innerHTML = html;
    card.hidden = false;
    card.dataset.kind = t.kind;
    anchor = a;
    a.setAttribute('aria-describedby', card.id);
    place(a, x);
  };

  /** Shows the card for a link after a moment; false when the link has nothing to preview. */
  const schedule = (a: HTMLAnchorElement, x?: number): boolean => {
    const t = targetOf(a);
    if (!t) return false;
    window.clearTimeout(hideTimer);
    if (anchor === a && !card.hidden) return true;
    window.clearTimeout(showTimer);
    showTimer = window.setTimeout(() => void open(a, t, x), SHOW_AFTER);
    return true;
  };
  const leave = () => {
    window.clearTimeout(showTimer);
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hide, HIDE_AFTER);
  };

  document.addEventListener('pointerover', (e) => {
    if (!canHover.matches || e.pointerType !== 'mouse') return;
    const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
    if (a) schedule(a, e.clientX);
  });
  // Leaving the link or the card (but not for the other one) hides the card after a moment, so
  // the pointer can cross the gap between them.
  document.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'mouse') return;
    const from = e.target as Element;
    const link = from.closest?.('a[href]');
    if (!link && !card.contains(from)) return;
    const to = e.relatedTarget as Node | null;
    if (to && (card.contains(to) || anchor?.contains(to) || link?.contains(to))) return;
    leave();
  });
  card.addEventListener('pointerenter', () => window.clearTimeout(hideTimer));

  // Keyboard: focusing a link shows its card; moving on hides it.
  document.addEventListener('focusin', (e) => {
    if (card.contains(e.target as Node)) return;
    const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
    if (!(a && a.matches(':focus-visible') && schedule(a))) leave();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !card.hidden) hide();
  });
  // A click goes somewhere; scrolling moves the link from under the card.
  document.addEventListener('click', () => hide(), true);
  addEventListener('scroll', () => !card.hidden && hide(), { passive: true });
  addEventListener('resize', () => !card.hidden && hide());
}
