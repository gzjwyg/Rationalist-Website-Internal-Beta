// The site header: publishes its height as --hdr (sticky bars sit below it) and slides away while
// the reader scrolls down, coming back on a deliberate scroll up, near the top, on focus, or when the
// reading strip is tapped; it stays while the settings are open.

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

  // Down a little hides; up takes a deliberate move (56px from the lowest point), so nudging back a
  // line to reread it does not bring the bars over the text. Near the top they always show.
  const panel = document.getElementById('settings')!;
  let height = header.offsetHeight;
  new ResizeObserver(() => (height = header.offsetHeight)).observe(header);
  let hidden = false;
  let turn = scrollY;
  let queued = false;
  const set = (on: boolean) => {
    hidden = on;
    turn = scrollY;
    root.classList.toggle('hdr-hidden', on);
  };
  const update = () => {
    queued = false;
    const y = scrollY;
    if (y < height * 2) {
      if (hidden) set(false);
      turn = y;
      return;
    }
    if (hidden) {
      turn = Math.max(turn, y);
      if (y < turn - 56) set(false);
    } else {
      turn = Math.min(turn, y);
      if (y > turn + 12 && panel.hidden && !header.contains(document.activeElement)) set(true);
    }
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
  header.addEventListener('focusin', () => hidden && set(false));
  // The reading strip (Reader.astro) brings the bars back when tapped.
  document.addEventListener('click', (e) => {
    if (hidden && (e.target as Element).closest?.('[data-read-strip]')) set(false);
  });
}
