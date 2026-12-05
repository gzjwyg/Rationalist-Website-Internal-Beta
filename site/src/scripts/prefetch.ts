// Pages load at once, as on sites that feel instant: when the pointer rests on a link to another
// page of this site, the browser fetches that page ahead of the click. Chrome and Edge do it from
// the speculation rules in Base.astro (`moderate`: after a short hover, or on pressing down);
// other browsers get the same here, with a prefetch hint. Only pages: never the API, sign-in,
// media, downloads or data files, which have effects or are large. Nothing is run ahead of time.

/** Paths that are not pages to prefetch. Kept in step with the rules in Base.astro. */
const NOT_PAGES = /^\/(api|account|media|data|vendor)\//;
const FILE = /\.(json|tsv|xml|txt|pdf|png|jpe?g|webp|svg|mp3|m4a|zip)$/i;

/** Whether a link leads to a page of this site worth fetching ahead. */
export function prefetchable(a: HTMLAnchorElement, here: Location | URL = location): string | null {
  if (a.hasAttribute('download') || a.target === '_blank' || a.closest('[data-no-prefetch]')) return null;
  let u: URL;
  try {
    u = new URL(a.getAttribute('href') ?? '', here.href);
  } catch {
    return null;
  }
  if (u.origin !== here.origin || NOT_PAGES.test(u.pathname) || FILE.test(u.pathname)) return null;
  if (u.pathname === here.pathname) return null;
  return u.pathname;
}

export function initPrefetch(): void {
  if (typeof HTMLScriptElement.supports === 'function' && HTMLScriptElement.supports('speculationrules')) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return;
  const done = new Set<string>();
  let timer = 0;
  const fetchAhead = (path: string) => {
    if (done.has(path) || done.size > 30) return;
    done.add(path);
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = path;
    document.head.append(link);
  };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
    const path = a && prefetchable(a);
    window.clearTimeout(timer);
    if (path) timer = window.setTimeout(() => fetchAhead(path), 120);
  });
  // A finger on a link: fetch while it is still down.
  document.addEventListener('touchstart', (e) => {
    const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
    const path = a && prefetchable(a);
    if (path) fetchAhead(path);
  }, { passive: true });
}
