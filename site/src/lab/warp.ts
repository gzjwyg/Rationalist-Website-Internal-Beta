// Departure: HUD modules that lead to a lab section leave /lab/ by a warp jump. The target page is
// prefetched on hover/focus and again as the jump starts; it arrives with `?arrive=warp`.
// With reduced motion, the low tier or the 2D map, a fast crossfade replaces the jump.

import type { Scene3D } from './scene.ts';
import { glass, stopDrone, whoosh } from './audio.ts';

const JUMP = 1.2;
const FLASH_AT = 0.95;

export interface WarpOptions {
  nav: HTMLElement;
  veil: HTMLElement;
  /** The live 3D scene when the jump can be drawn; null for the crossfade. */
  scene(): Scene3D | null;
  reduced: boolean;
}

const fetched = new Set<string>();
export function prefetch(href: string) {
  const url = new URL(href, location.href).href;
  if (fetched.has(url)) return;
  fetched.add(url);
  const l = document.createElement('link');
  l.rel = 'prefetch';
  l.href = url;
  document.head.append(l);
}

export function destination(a: HTMLAnchorElement) {
  const url = new URL(a.href, location.href);
  if (a.dataset.warp === 'arrive') url.searchParams.set('arrive', 'warp');
  return url.href;
}

export function initWarp(o: WarpOptions) {
  const body = document.body;
  let busy = false;
  const links = [...o.nav.querySelectorAll<HTMLAnchorElement>('a[data-warp]')];
  for (const a of links) {
    const early = () => prefetch(a.href);
    a.addEventListener('pointerenter', early);
    a.addEventListener('focus', early);
    a.addEventListener('touchstart', early, { passive: true });
    // Enter on a focused link fires this click as well.
    a.addEventListener('click', (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      jump(a);
    });
  }

  function jump(a: HTMLAnchorElement) {
    if (busy) return;
    busy = true;
    prefetch(a.href);
    const href = destination(a);
    a.classList.add('is-target');
    const s = o.scene();
    if (!s || o.reduced) {
      body.classList.add('is-fading');
      glass();
      setTimeout(() => location.assign(href), 260);
      return;
    }
    body.classList.add('is-warping');
    stopDrone();
    whoosh(JUMP);
    s.warp(JUMP);
    setTimeout(() => {
      o.veil.classList.add('is-on');
      s.flash();
    }, FLASH_AT * 1000);
    setTimeout(() => location.assign(href), JUMP * 1000 + 60);
  }

  // Back/forward cache: the page comes back mid-flash; return it to the scene.
  addEventListener('pageshow', (e) => {
    if (!e.persisted || !busy) return;
    busy = false;
    body.classList.remove('is-warping', 'is-fading');
    o.veil.classList.remove('is-on');
    links.forEach((a) => a.classList.remove('is-target'));
    o.scene()?.unwarp();
  });
}
