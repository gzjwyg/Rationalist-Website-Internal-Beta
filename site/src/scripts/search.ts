// Site search, shared by the search page (pages/search.astro) and the search palette
// (scripts/palette.ts): Pagefind's full-text index, plus the glossary's own terms.

import { escapeHtml, load, save } from './store.ts';

/** One result. The *Html fields are safe to insert: escaped, with matches wrapped in <mark>. */
export interface Hit {
  url: string;
  kind: string;
  titleHtml: string;
  enHtml?: string;
  excerptHtml: string;
  subs: { url: string; title: string }[];
}

export type SearchResult = { hits: Hit[] } | 'superseded' | 'unavailable';

interface PfResult {
  url: string;
  excerpt: string;
  meta: { title?: string };
  filters: Record<string, string[]>;
  sub_results?: { url: string; title: string; excerpt: string }[];
}
interface Pagefind {
  options(o: object): Promise<void>;
  debouncedSearch(q: string, o?: object, ms?: number): Promise<{ results: { data(): Promise<PfResult> }[] } | null>;
}

let pf: Promise<Pagefind | null> | null = null;

/** Loads the index script once; null when the site was built without it (dev mode). */
export function loadIndex(): Promise<Pagefind | null> {
  return (pf ??= (async () => {
    try {
      const url = '/pagefind/pagefind.js';
      const p = (await import(/* @vite-ignore */ url)) as Pagefind;
      await p.options({ excerptLength: 40 });
      return p;
    } catch {
      return null;
    }
  })());
}

// The glossary is one page in the index, so a hit on it would only say "术语表". Match the terms
// themselves instead and link each one to its entry (/glossary/#id).
interface Term { id: string; zh: string; en: string; zh_variants: string[]; en_variants: string[]; zh_avoid: string[]; note?: string }
let terms: Promise<Term[] | null> | null = null;
const glossary = () =>
  (terms ??= fetch('/glossary.json')
    .then((r) => (r.ok ? (r.json() as Promise<{ terms: Term[] }>) : null))
    .then((j) => j?.terms ?? null)
    .catch(() => null));

export function matchTerms<T extends Term>(list: T[], q: string, limit = 5): T[] {
  const n = q.toLowerCase();
  const rank = (t: Term) => {
    const names = [t.zh, t.en, ...t.zh_variants, ...t.en_variants, ...t.zh_avoid].map((x) => x.toLowerCase());
    if (names.includes(n)) return 0;
    if (names.some((x) => x.startsWith(n))) return 1;
    if (names.some((x) => x.includes(n))) return 2;
    return t.note?.toLowerCase().includes(n) ? 3 : 9;
  };
  return list
    .map((t) => [rank(t), t] as const)
    .filter(([r]) => r < 9)
    .sort((a, b) => a[0] - b[0])
    .slice(0, limit)
    .map(([, t]) => t);
}

/** Escapes `text` and marks the first occurrence of `q` in it. */
export function markFirst(text: string, q: string): string {
  const safe = escapeHtml(text);
  const needle = escapeHtml(q);
  const i = needle ? safe.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  return i < 0 ? safe : `${safe.slice(0, i)}<mark>${safe.slice(i, i + needle.length)}</mark>${safe.slice(i + needle.length)}`;
}

/**
 * Searches pages and terms. `type` narrows to one 类型 (文章, 小说, 播客, 术语, 阅读指南); '' is all.
 * Typing fast supersedes earlier calls, which then resolve to 'superseded'.
 */
export async function searchSite(q: string, type = '', opts: { pages?: number; terms?: number } = {}): Promise<SearchResult> {
  const termsPromise = glossary();
  const p = await loadIndex();
  if (!p) return 'unavailable';
  const search = await p.debouncedSearch(q, type ? { filters: { 类型: type } } : {}, 200);
  if (!search) return 'superseded';
  const [all, pages] = await Promise.all([termsPromise, Promise.all(search.results.slice(0, opts.pages ?? 30).map((r) => r.data()))]);
  const termHits = all && (type === '' || type === '术语') ? matchTerms(all, q, opts.terms ?? 5) : [];
  let items = pages;
  // With the term list loaded, the glossary page itself is replaced by its matching entries.
  if (all) items = items.filter((d) => !d.url.startsWith('/glossary/'));
  return {
    hits: [
      ...termHits.map((t) => ({
        url: `/glossary/#${encodeURIComponent(t.id)}`,
        kind: '术语',
        titleHtml: markFirst(t.zh, q),
        enHtml: markFirst(t.en, q),
        excerptHtml: t.note ? markFirst(t.note, q) : '',
        subs: [],
      })),
      ...items.map((d) => ({
        url: d.url,
        kind: d.filters['类型']?.[0] ?? '其他',
        titleHtml: escapeHtml(d.meta.title ?? d.url),
        // Pagefind's excerpt is already escaped, with its matches in <mark>.
        excerptHtml: d.excerpt,
        subs: (d.sub_results ?? []).filter((s) => s.url !== d.url).map((s) => ({ url: s.url, title: s.title })),
      })),
    ],
  };
}

// Recent searches, newest first, as in DocSearch: kept when a result is opened.
const RECENT_KEY = 'recent-searches';
const RECENT_MAX = 5;

export function recentSearches(): string[] {
  const list = load<unknown>(RECENT_KEY, []);
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
}

export function rememberSearch(q: string): void {
  const t = q.trim();
  if (!t) return;
  save(RECENT_KEY, [t, ...recentSearches().filter((x) => x !== t)].slice(0, RECENT_MAX));
}

export function forgetSearch(q?: string): void {
  save(RECENT_KEY, q === undefined ? [] : recentSearches().filter((x) => x !== q));
}
