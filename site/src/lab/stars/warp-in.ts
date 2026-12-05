// Hyperspace hand-off to /lab/stars/. Self-contained so other lab pages can copy it as is.
//   <a href="/lab/stars/" data-warp>星空</a>  +  bindWarpLinks()
// The receiving page checks arrivedByWarp() and skips its opening for the hyperspace arrival.

const PARAM = 'arrive';

/** `href` with ?arrive=warp added. */
export function warpHref(href = '/lab/stars/'): string {
  const u = new URL(href, location.href);
  u.searchParams.set(PARAM, 'warp');
  return u.pathname + u.search + u.hash;
}

/** Leave with a short fade to deep blue, then navigate. */
export function warpTo(href = '/lab/stars/', ms = 380) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return location.assign(warpHref(href));
  const veil = document.createElement('div');
  veil.style.cssText = `position:fixed;inset:0;z-index:2147483647;pointer-events:none;opacity:0;transition:opacity ${ms}ms ease-in;background:radial-gradient(circle at 50% 50%,rgba(150,185,245,0.42) 0,#26408a 26%,#070d1c 68%)`;
  document.body.append(veil);
  requestAnimationFrame(() => (veil.style.opacity = '1'));
  setTimeout(() => location.assign(warpHref(href)), ms);
}

/** Make every `a[data-warp]` leave through hyperspace. */
export function bindWarpLinks(root: ParentNode = document) {
  root.querySelectorAll<HTMLAnchorElement>('a[data-warp]').forEach((a) =>
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      warpTo(a.href);
    }),
  );
}

/** True on a hyperspace arrival; removes the flag so a reload plays the normal opening. */
export function arrivedByWarp(): boolean {
  const u = new URL(location.href);
  if (u.searchParams.get(PARAM) !== 'warp') return false;
  u.searchParams.delete(PARAM);
  history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  return true;
}
