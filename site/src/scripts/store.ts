// localStorage helpers. Storage can be unavailable (private mode, blocked
// cookies), so every access is wrapped and the site works without it.

const PREFIX = 'rw:';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

export function loadSession<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function saveSession(key: string, value: unknown): void {
  try {
    if (value === null) sessionStorage.removeItem(PREFIX + key);
    else sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

// ---- reading progress -------------------------------------------------------

export interface Progress {
  /** The furthest paragraph seen: what counts for 读完 and experience. */
  block: number;
  total: number;
  at: number;
  /** Where the reader was last: the paragraph at the top of the screen. Resuming goes here. */
  pos?: number;
}

export interface RecentItem {
  url: string;
  title: string;
  kind: string;
  block: number;
  total: number;
  at: number;
  pos?: number;
}

export function getProgress(url: string): Progress | null {
  return load<Record<string, Progress>>('progress', {})[url] ?? null;
}

export function setProgress(url: string, p: Progress, recent: Omit<RecentItem, 'block' | 'total' | 'at'>): void {
  const all = load<Record<string, Progress>>('progress', {});
  all[url] = p;
  save('progress', all);
  const list = load<RecentItem[]>('recent', []).filter((r) => r.url !== url);
  list.unshift({ ...recent, block: p.block, total: p.total, at: p.at, pos: p.pos });
  save('recent', list.slice(0, 20));
}

/** Chapters finished per work, and the "read up to" level used by Ask. */
export function markChapterRead(work: string, spoilerKey: string, chapter: number): void {
  const read = new Set(load<number[]>(`read:${work}`, []));
  read.add(chapter);
  save(`read:${work}`, [...read].sort((a, b) => a - b));
  const level = load<number>(`spoiler:${spoilerKey}`, 0);
  if (chapter > level) save(`spoiler:${spoilerKey}`, chapter);
}

export function readChapters(work: string): Set<number> {
  return new Set(load<number[]>(`read:${work}`, []));
}

/** null means "finished / no limit". */
export function getSpoilerLevel(key: string): number | null {
  return load<number | null>(`spoiler:${key}`, 0);
}

export function setSpoilerLevel(key: string, level: number | null): void {
  save(`spoiler:${key}`, level);
}

// ---- small UI helpers -------------------------------------------------------

/** A paragraph's text for quoting, sharing and asking: footnote markers dropped, and each formula
 *  once, as TeX (KaTeX renders it twice, as MathML for screen readers and as HTML). */
export function plainText(el: HTMLElement | null): string {
  if (!el) return '';
  const c = el.cloneNode(true) as HTMLElement;
  c.querySelectorAll('.fnref, .blk-act, .blk-menu-key, .blk-cmt').forEach((x) => x.remove());
  // A formula is quoted as its TeX source: the rendered text of a fraction or matrix reads wrong.
  c.querySelectorAll('.katex').forEach((k) => {
    const tex = k.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    k.replaceWith(tex ? (k.closest('.katex-display') ? ` $$${tex}$$ ` : `$${tex}$`) : (k.querySelector('.katex-html')?.textContent ?? ''));
  });
  return (c.textContent ?? '').replace(/\s+/g, ' ').trim();
}

let toastTimer: number | undefined;

export function toast(message: string): void {
  let el = document.querySelector<HTMLDivElement>('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = message;
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el!.hidden = true), 2200);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
