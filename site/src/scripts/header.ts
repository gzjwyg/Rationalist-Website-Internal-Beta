// The site header: publishes its height as --hdr (sticky bars sit below it) and slides away while
// the reader scrolls down, coming back on any scroll up, on focus, or while the settings are open.
// Not on /feed/, whose one-card screens are measured with the header in place.

export function initHeader() {
  const header = document.querySelector<HTMLElement>('.site-header')!;
  const root = document.documentElement;
  const measure = () => root.style.setProperty('--hdr', `${header.offsetHeight}px`);
  new ResizeObserver(measure).observe(header);
  measure();

  // Phones: the nav scrolls sideways. Bring the current section into view, and fade the edge that
  // has more sections beyond it.
  const nav = header.querySelector<HTMLElement>('.site-nav')!;
  const current = nav.querySelector<HTMLElement>('[aria-current]');
  if (current && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
  const edges = () => {
    nav.classList.toggle('more-left', nav.scrollLeft > 4);
    nav.classList.toggle('more-right', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4);
  };
  nav.addEventListener('scroll', edges, { passive: true });
  new ResizeObserver(edges).observe(nav);
  edges();

  if (document.body.classList.contains('feed-page')) return;

  const panel = document.getElementById('settings')!;
  let lastY = scrollY;
  let queued = false;
  const update = () => {
    queued = false;
    const y = scrollY;
    if (Math.abs(y - lastY) < 8) return;
    const hide = y > lastY && y > header.offsetHeight * 2 && panel.hidden && !header.contains(document.activeElement);
    root.classList.toggle('hdr-hidden', hide);
    lastY = y;
  };
  addEventListener(
    'scroll',
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(update);
    },
    { passive: true },
  );
  header.addEventListener('focusin', () => root.classList.remove('hdr-hidden'));
}
