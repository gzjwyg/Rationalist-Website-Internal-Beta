import type { ReaderContext } from './context.ts';

export function init(ctx: ReaderContext) {
  const { reader } = ctx;
  // ---- images open full size ----------------------------------------------------------
  const zoomable = (img: HTMLImageElement) => img.naturalWidth > img.clientWidth * 1.15;
  // Avatars are part of a post header, not illustrations to open full size, except on an empty
  // post, where the icon's expression (sometimes with words in it) is the whole post.
  for (const img of reader.querySelectorAll<HTMLImageElement>('.zh img:not(.avatar), .en img:not(.avatar), .is-empty-post img.avatar')) {
    const mark = () => img.classList.toggle('zoomable', zoomable(img));
    if (img.complete) mark();
    else img.addEventListener('load', mark, { once: true });
  }
  reader.addEventListener('click', (e) => {
    const img = (e.target as HTMLElement).closest<HTMLImageElement>('img.zoomable');
    if (img && !img.closest('a')) openImage(img);
  });

}

/** A full-screen view of an image: fitted first, tap for actual size, Esc or tap outside to close. */
function openImage(img: HTMLImageElement) {
  const dlg = document.createElement('dialog');
  dlg.className = 'img-dlg';
  dlg.setAttribute('aria-label', '查看图片');
  const big = document.createElement('img');
  big.src = img.currentSrc || img.src;
  big.alt = img.alt;
  const cap = img.closest('figure')?.querySelector('figcaption')?.textContent?.trim();
  dlg.append(big);
  if (cap) {
    const p = document.createElement('p');
    p.className = 'img-cap';
    p.textContent = cap;
    dlg.append(p);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'img-close';
  close.textContent = '✕';
  close.setAttribute('aria-label', '关闭');
  dlg.append(close);
  dlg.addEventListener('click', (e) => {
    if (e.target === big) dlg.classList.toggle('is-actual');
    else dlg.close();
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
