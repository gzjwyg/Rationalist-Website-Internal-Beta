import { drawCard } from '../share.ts';
import { copyText } from '../store.ts';

import type { ReaderContext } from './context.ts';
import { $ } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { data: d, title, pageUrl, toast } = ctx;
  // ---- share cards -----------------------------------------------------------------
  const share = $<HTMLDialogElement>('#share-dlg')!;
  const img = $<HTMLImageElement>('[data-share-img]', share)!;
  const dl = $<HTMLAnchorElement>('[data-share-download]', share)!;
  const withEn = $<HTMLInputElement>('[data-share-en]', share)!;
  let shareText = { zh: '', en: '' };
  let objectUrl = '';

  async function renderShare() {
    const blob = await drawCard({
      zh: shareText.zh || shareText.en,
      en: withEn.checked && shareText.zh ? shareText.en : undefined,
      title,
      titleEn: d.titleEn,
      siteName: d.siteName!,
      url: pageUrl(),
    });
    if (!blob) return toast('生成失败');
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(blob);
    img.src = objectUrl;
    dl.href = objectUrl;
    dl.download = `${title}.png`;
  }
  function openShare(zh: string, en: string) {
    shareText = { zh, en };
    withEn.parentElement!.hidden = !(zh && en);
    share.showModal();
    void renderShare();
  }
  withEn.addEventListener('change', () => void renderShare());
  $('[data-share-close]', share)!.addEventListener('click', () => share.close());

  ctx.openShare = openShare;

  // A heading's "#" (Reader.astro) goes to its section and copies the link, as 复制链接 does.
  ctx.reader.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a.h-anchor');
    if (!a) return;
    void copyText(pageUrl(a.hash.slice(1))).then((ok) => ok && toast('已复制本节链接'));
  });

}
