// The search palette. ⌘K / Ctrl+K, "/" or the header's search field opens a dialog that searches as
// you type, the way GitHub's command palette, shadcn/ui's Command (cmdk), Starlight and VitePress do:
// ↑ ↓ choose a result, Enter opens it, Esc closes. While the field is empty it offers the recent
// searches (as DocSearch does). Without JavaScript the header link still goes to /search/.

import type { Hit } from './search.ts';
import { forgetSearch, loadIndex, markFirst, recentSearches, rememberSearch, searchSite } from './search.ts';
import { escapeHtml } from './store.ts';

const MAX_PAGES = 8;
const MAX_TERMS = 3;
const ICON_SEARCH =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>';
const ICON_RECENT =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path><path d="M3 3v5h5"></path><path d="M12 7v5l3 2"></path></svg>';

let dlg: HTMLDialogElement | null = null;
let input: HTMLInputElement;
let list: HTMLElement;
let status: HTMLElement;
let more: HTMLAnchorElement;
let active = -1;
let seq = 0;

const options = () => [...list.querySelectorAll<HTMLAnchorElement>('[role="option"]')];

function setActive(i: number, scroll = true) {
  const all = options();
  active = all.length ? (i + all.length) % all.length : -1;
  all.forEach((o, n) => o.setAttribute('aria-selected', String(n === active)));
  const cur = all[active];
  if (cur) {
    input.setAttribute('aria-activedescendant', cur.id);
    if (scroll) cur.scrollIntoView({ block: 'nearest' });
  } else input.removeAttribute('aria-activedescendant');
  input.setAttribute('aria-expanded', String(all.length > 0));
}

function say(text: string, visible = true) {
  status.textContent = text;
  status.classList.toggle('sr-only', !visible);
}

function showRecent() {
  const recent = recentSearches();
  list.innerHTML = recent.length
    ? `<div role="group" aria-labelledby="sd-g-recent"><div class="sd-gh"><span id="sd-g-recent">最近搜索</span><button type="button" class="sd-clear" data-clear>清除</button></div>` +
      recent
        .map(
          (q, i) =>
            `<a role="option" tabindex="-1" id="sd-o-${i}" class="sd-opt sd-recent" href="/search/?q=${encodeURIComponent(q)}" data-q="${escapeHtml(q)}">${ICON_RECENT}<span>${escapeHtml(q)}</span></a>`,
        )
        .join('') +
      '</div>'
    : '';
  say(recent.length ? '' : '搜索文章、小说、播客和术语，中文英文都可以。');
  setActive(recent.length ? 0 : -1);
}

function render(hits: Hit[]) {
  const terms = hits.filter((h) => h.kind === '术语').slice(0, MAX_TERMS);
  const pages = hits.filter((h) => h.kind !== '术语').slice(0, MAX_PAGES);
  // Groups in the order their best result ranks; terms (exact names) first.
  const groups = new Map<string, Hit[]>();
  for (const h of [...terms, ...pages]) groups.set(h.kind, [...(groups.get(h.kind) ?? []), h]);
  let n = 0;
  list.innerHTML = [...groups]
    .map(
      ([kind, items], g) =>
        `<div role="group" aria-labelledby="sd-g-${g}"><div class="sd-gh" id="sd-g-${g}">${escapeHtml(kind)}</div>` +
        items
          .map(
            (h) =>
              `<a role="option" tabindex="-1" id="sd-o-${n++}" class="sd-opt" href="${escapeHtml(h.url)}">` +
              `<span class="sd-t">${h.titleHtml}${h.enHtml ? `<span class="sd-en" lang="en">${h.enHtml}</span>` : ''}</span>` +
              (h.excerptHtml ? `<span class="sd-x">${h.excerptHtml}</span>` : '') +
              '</a>',
          )
          .join('') +
        '</div>',
    )
    .join('');
  const shown = terms.length + pages.length;
  say(shown ? `${shown} 个结果` : '没有找到结果。换个说法，或者试试英文原题。', !shown);
  setActive(shown ? 0 : -1, false);
  list.scrollTop = 0;
}

type Title = [string, string, string, string];
let titleIndex: Promise<Title[]> | undefined;
function titles() {
  return titleIndex ??= fetch('/data/search-titles.json').then(r => {
    if (!r.ok) throw Error();
    return r.json() as Promise<Title[]>;
  }).catch(() => { titleIndex = undefined; return []; });
}
function titleHits(rows: Title[], q: string): Hit[] {
  const query = q.toLowerCase();
  return rows.filter(([, , zh, en]) => [zh, en].some(t => t?.toLowerCase().includes(query)))
    .sort((a, b) => Number(b.slice(2).some(t => t?.toLowerCase() === query)) - Number(a.slice(2).some(t => t?.toLowerCase() === query)))
    .slice(0, MAX_PAGES).map(([url, kind, zh, en]) => ({
      url, kind, titleHtml: markFirst(zh, q), enHtml: en ? markFirst(en, q) : '', excerptHtml: '', subs: [],
    }));
}

async function run() {
  const q = input.value.trim();
  more.href = q ? `/search/?q=${encodeURIComponent(q)}` : '/search/';
  const mine = ++seq;
  if (!q) return showRecent();
  // Say something if the index is slow to arrive (first search on a slow connection).
  list.replaceChildren();
  setActive(-1, false);
  say('');
  let finished = false;
  let quick: Hit[] = [];
  const preview = titles().then(rows => {
    if (mine !== seq || finished) return;
    quick = titleHits(rows, q);
    if (quick.length) render(quick);
  });
  const slow = window.setTimeout(() => mine === seq && !quick.length && say('正在搜索…'), 400);
  const r = await searchSite(q, '', { pages: MAX_PAGES + 1, terms: MAX_TERMS });
  if (r === 'unavailable') await preview;
  finished = true;
  window.clearTimeout(slow);
  if (mine !== seq || r === 'superseded') return;
  if (r === 'unavailable') {
    if (quick.length) return;
    list.innerHTML = '';
    setActive(-1);
    say('搜索暂时不可用，可以去搜索页再试。');
    return;
  }
  const prior = options()[active]?.getAttribute('href');
  const seen = new Set(quick.map(h => h.url));
  render([...quick, ...r.hits.filter(h => !seen.has(h.url))]);
  const index = prior ? options().findIndex(a => a.getAttribute('href') === prior) : -1;
  if (index >= 0) setActive(index, false);
}

function choose(opt: HTMLAnchorElement, newTab = false) {
  if (opt.dataset.q !== undefined) {
    input.value = opt.dataset.q;
    input.focus();
    void run();
    return;
  }
  rememberSearch(input.value);
  if (newTab) {
    window.open(opt.href, '_blank', 'noopener');
    return;
  }
  dlg!.close();
  location.href = opt.href;
}

function build(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.className = 'search-dlg';
  d.setAttribute('aria-label', '搜索');
  d.innerHTML =
    `<div class="sd-field">${ICON_SEARCH}` +
    '<input type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="sd-list" aria-label="搜索" placeholder="搜索文章、小说、播客和术语" autocomplete="off" spellcheck="false" enterkeyhint="search" />' +
    '<button type="button" class="sd-cancel" data-close>取消</button></div>' +
    '<div class="sd-body"><p class="sd-status" role="status"></p><div id="sd-list" role="listbox" aria-label="搜索结果"></div></div>' +
    '<div class="sd-foot"><span class="sd-keys"><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span class="sd-keys"><kbd>↵</kbd> 打开</span><span class="sd-keys"><kbd>Esc</kbd> 关闭</span><a class="sd-more" href="/search/">在搜索页查看全部结果 →</a></div>';
  document.body.append(d);
  input = d.querySelector('input')!;
  list = d.querySelector('#sd-list')!;
  status = d.querySelector('.sd-status')!;
  more = d.querySelector('.sd-more')!;

  let composing = false;
  input.addEventListener('compositionstart', () => (composing = true));
  input.addEventListener('compositionend', () => {
    composing = false;
    void run();
  });
  // Pinyin still being composed is not searched; the finished word is (compositionend).
  input.addEventListener('input', () => composing || void run());
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || composing) return; // Enter and arrows belong to the input method.
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(active + (e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const opt = options()[active];
      if (opt) choose(opt, e.metaKey || e.ctrlKey);
      else if (input.value.trim()) location.href = more.href;
    }
  });
  list.addEventListener('pointermove', (e) => {
    const opt = (e.target as HTMLElement).closest<HTMLAnchorElement>('[role="option"]');
    const i = opt ? options().indexOf(opt) : -1;
    if (i >= 0 && i !== active) setActive(i, false);
  });
  list.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-clear]')) {
      forgetSearch();
      showRecent();
      input.focus();
      return;
    }
    const opt = t.closest<HTMLAnchorElement>('[role="option"]');
    if (!opt) return;
    if (opt.dataset.q !== undefined) {
      e.preventDefault();
      choose(opt);
    } else if (!(e.metaKey || e.ctrlKey || e.shiftKey)) {
      rememberSearch(input.value);
      d.close(); // a link to the page already open (a glossary entry) would otherwise leave it up
    } else rememberSearch(input.value);
  });
  // A click on the dimmed page or on 取消 closes it.
  d.addEventListener('click', (e) => (e.target === d || (e.target as HTMLElement).closest('[data-close]')) && d.close());
  return d;
}

export function openPalette() {
  dlg ??= build();
  if (!dlg.open) dlg.showModal();
  input.focus();
  input.select();
  void titles();
  void loadIndex(); // start fetching the index while the reader types
  void run();
}

/** The search page has its own field: the shortcuts focus it there instead. */
function pageField(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('[data-search-form] input');
}

export function openSearch() {
  const field = pageField();
  if (field) {
    field.focus();
    field.select();
  } else openPalette();
}

export function initPalette() {
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-search-open]');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openSearch();
  });
  // ⌘K / Ctrl+K works even while typing elsewhere, as on GitHub; pressed again it closes.
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
    if (document.querySelector('dialog[open]:not(.search-dlg)')) return;
    e.preventDefault();
    if (dlg?.open) dlg.close();
    else openSearch();
  });
}
