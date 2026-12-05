import { ASK, SITE } from '../../config.ts';
import { copyText } from '../store.ts';

import type { ReaderContext } from './context.ts';
import { $, blockText } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { reader, url, title, pageUrl, toast } = ctx;
  // ---- problem reports -------------------------------------------------------------
  const dlg = $<HTMLDialogElement>('#report-dlg')!;
  const form = $<HTMLFormElement>('[data-report-form]', dlg)!;
  const status = $<HTMLElement>('[data-report-status]', dlg)!;
  let reportBlock: HTMLElement | null = null;

  function openReport(blk: HTMLElement | null, quote?: string) {
    reportBlock = blk;
    form.reset();
    status.textContent = '';
    $<HTMLElement>('[data-report-quote]', dlg)!.textContent = blk
      ? `第 ${blk.dataset.n} 段：${blockText(blk, 'zh') || blockText(blk, 'en')}`
      : `整篇：《${title}》`;
    dlg.showModal();
    if (quote !== undefined) {
      $<HTMLElement>('[data-report-quote]', dlg)!.textContent = `第 ${blk!.dataset.n} 段：「${quote}」`;
      const message = form.elements.namedItem('message') as HTMLTextAreaElement;
      message.value = `「${quote}」`;
      message.focus();
      message.setSelectionRange(message.value.length, message.value.length);
    }
  }
  $<HTMLButtonElement>('[data-report-page]', reader)?.addEventListener('click', () => openReport(null));

  form.addEventListener('submit', async (e) => {
    const submitter = (e as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.value !== 'send') return;
    e.preventDefault();
    const fd = new FormData(form);
    const body = {
      page_url: url,
      page_title: title,
      block_id: reportBlock?.id ?? null,
      kind: fd.get('kind'),
      message: fd.get('message'),
      suggestion: fd.get('suggestion') || null,
      contact: fd.get('contact') || null,
      text_zh: reportBlock ? blockText(reportBlock, 'zh') : null,
      text_en: reportBlock ? blockText(reportBlock, 'en') : null,
    };
    status.textContent = '正在提交…';
    try {
      const res = await fetch(`${ASK.apiBase}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(String(res.status));
      dlg.close();
      toast('已提交，谢谢！');
    } catch {
      const kind = form.querySelector<HTMLSelectElement>('[name=kind]')?.selectedOptions[0]?.textContent ?? String(body.kind);
      const text = `【问题报告】《${title}》${reportBlock ? `第 ${reportBlock.dataset.n} 段` : '整篇'}\n${pageUrl(reportBlock?.id)}\n类型：${kind}\n说明：${body.message}${body.suggestion ? `\n建议：${body.suggestion}` : ''}`;
      const copied = await copyText(text);
      // Say where to send it only if the site has somewhere to send it.
      const to = SITE.contactEmail
        ? `可以发邮件到 <a href="mailto:${SITE.contactEmail}">${SITE.contactEmail}</a>。`
        : SITE.feedbackFallbackUrl
          ? `可以在<a href="${SITE.feedbackFallbackUrl}" target="_blank" rel="noopener">这里</a>提交。`
          : '请稍后再试。';
      status.innerHTML = `提交服务暂时不可用。${copied ? '内容已复制，' : ''}${to}`;
    }
  });

  ctx.openReport = openReport;

}
