// The Ask page: questions in Chinese, answers from the backend (api/openapi.yaml)
// with citations, bilingual quotes, spoiler limits and feedback.

import { ASK } from '../config.ts';
import type { AskContext, AskRequest, AskResponse, Citation, Health, Scope, SpoilerLimit, Turn } from '../lib/api.ts';
import { copyText, escapeHtml, getSpoilerLevel, loadSession, saveSession, setSpoilerLevel, toast } from './store.ts';
import { answerToText, renderAnswer } from './mdlite.ts';

interface Exchange {
  q: string;
  context: AskContext | null;
  a: AskResponse | null;
  error?: string;
  rated?: 'up' | 'down';
}

interface FaqInfo {
  question: string;
  url: string;
  work?: string;
  max_chapter?: number;
  scope: Scope;
}

const SOURCE_LABEL: Record<string, string> = {
  hpmor: 'HPMOR',
  article: '文章',
  reddit: 'Reddit',
  review: '书评',
  podcast: '播客',
  faq: '问答',
  other: '资料',
};

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export function initAsk() {
  const thread = $('[data-thread]');
  const form = $<HTMLFormElement>('[data-ask-form]');
  const input = $<HTMLTextAreaElement>('[data-question]');
  const send = $<HTMLButtonElement>('[data-send]');
  const scopeSeg = $('[data-scope]');
  const spoilerBox = $('[data-spoiler]');
  const spoilerSel = $<HTMLSelectElement>('[data-spoiler-select]');
  const ctxChip = $('[data-context]');
  const suggestBox = $('[data-suggest]');
  const faqBox = $('[data-faq]');
  const statusLine = $('[data-service]');
  const work = ASK.works[0];
  const faqs: FaqInfo[] = JSON.parse(document.getElementById('faq-data')?.textContent || '[]');

  const params = new URLSearchParams(location.search);
  let scope: Scope = (loadSession<Scope | null>('ask-scope', null) ?? 'hpmor') as Scope;
  if (params.get('work') && ASK.works.some((w) => w.key === params.get('work'))) scope = 'hpmor';
  const ps = params.get('scope');
  if (ps === 'hpmor' || ps === 'library' || ps === 'all') scope = ps;
  let context = loadSession<AskContext | null>('ask-context', null);
  let history = loadSession<Exchange[]>('ask-thread', []);
  let busy = false;

  // ---- scope & spoiler controls ----------------------------------------------------
  const spoiler = (): SpoilerLimit | null =>
    work ? { work: work.key, max_chapter: spoilerSel.value === 'done' ? null : Number(spoilerSel.value) } : null;

  const syncScope = () => {
    scopeSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === scope)));
    spoilerBox.hidden = scope === 'library';
    saveSession('ask-scope', scope);
    renderSuggestions();
  };
  scopeSeg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-value]');
    if (!b) return;
    scope = b.dataset.value as Scope;
    syncScope();
  });

  if (work) {
    const level = getSpoilerLevel(work.key);
    spoilerSel.value = level === null ? 'done' : String(Math.min(level, work.chapters));
    spoilerSel.addEventListener('change', () => {
      setSpoilerLevel(work.key, spoilerSel.value === 'done' ? null : Number(spoilerSel.value));
      renderSuggestions();
      renderFaqs();
    });
  }
  const level = () => (spoilerSel.value === 'done' ? Infinity : Number(spoilerSel.value));

  // ---- context chip ("ask about this paragraph") -----------------------------------
  const renderContext = () => {
    ctxChip.hidden = !context;
    if (!context) return;
    const snippet = (context.text_zh || context.text_en || '').slice(0, 60);
    ctxChip.querySelector('[data-context-text]')!.textContent = context.block_id
      ? `关于《${context.title}》中的一段：${snippet}${snippet.length >= 60 ? '…' : ''}`
      : `关于《${context.title}》`;
  };
  ctxChip.querySelector('[data-context-clear]')!.addEventListener('click', () => {
    context = null;
    saveSession('ask-context', null);
    renderContext();
  });

  // ---- suggestions and FAQ ---------------------------------------------------------
  function renderSuggestions() {
    const list = ASK.suggestions.filter(
      (s) => (scope === 'all' || s.scope === scope) && (s.minChapter === undefined || s.minChapter <= level()),
    );
    suggestBox.innerHTML = list
      .map((s) => `<button type="button" class="chip" data-q="${escapeHtml(s.q)}">${escapeHtml(s.q)}</button>`)
      .join('');
    suggestBox.hidden = history.length > 0 || list.length === 0;
  }
  suggestBox.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-q]');
    if (b) void ask(b.dataset.q!);
  });

  // Each FAQ is gated by the reader's progress in its own work.
  const levelFor = (w?: string) => (!w || w === work?.key ? level() : (getSpoilerLevel(w) ?? Infinity));

  function renderFaqs() {
    const visible = faqs.filter((f) => f.max_chapter === undefined || f.max_chapter <= levelFor(f.work));
    const hidden = faqs.length - visible.length;
    faqBox.innerHTML =
      visible.map((f) => `<li><a href="${escapeHtml(f.url)}">${escapeHtml(f.question)}</a></li>`).join('') +
      (hidden ? `<li class="muted">另有 ${hidden} 条含后续剧情，读到相应章节后显示</li>` : '');
    faqBox.closest<HTMLElement>('[data-faq-wrap]')!.hidden = faqs.length === 0;
  }

  // ---- rendering answers ------------------------------------------------------------
  const citeId = (a: AskResponse, n: number) => `c-${a.answer_id}-${n}`;

  function citationHtml(a: AskResponse, c: Citation): string {
    const link = c.local_url || c.url;
    const where = [SOURCE_LABEL[c.source_type] ?? '资料', c.chapter ? `第 ${c.chapter} 章` : '', c.author ?? '', c.date ?? '']
      .filter(Boolean)
      .join(' · ');
    const zh = c.quote_zh
      ? `<p class="c-zh">${escapeHtml(c.quote_zh)} <span class="c-tag">${c.quote_zh_reviewed ? '本站译文' : 'AI 译'}</span></p>`
      : '';
    const en = c.quote_en ? `<p class="c-en" lang="en">${escapeHtml(c.quote_en)}</p>` : '';
    const links = [
      c.local_url ? `<a href="${escapeHtml(c.local_url)}">读本站译文</a>` : '',
      c.url ? `<a href="${escapeHtml(c.url)}" target="_blank" rel="noopener nofollow">原文 ↗</a>` : '',
    ]
      .filter(Boolean)
      .join('');
    return `<li class="cite" id="${citeId(a, c.n)}">
      <div class="c-head"><span class="c-n">${c.n}</span><span class="c-where">${escapeHtml(where)}</span></div>
      <div class="c-title">${link ? `<a href="${escapeHtml(link)}"${c.local_url ? '' : ' target="_blank" rel="noopener nofollow"'}>${escapeHtml(c.title)}</a>` : escapeHtml(c.title)}</div>
      ${zh || en ? `<blockquote>${zh}${en}</blockquote>` : ''}
      ${links ? `<div class="c-links">${links}</div>` : ''}
    </li>`;
  }

  function exchangeHtml(ex: Exchange, i: number, streaming = false): string {
    const ctx = ex.context ? `<div class="q-ctx">关于《${escapeHtml(ex.context.title)}》${ex.context.block_id ? '中的一段' : ''}</div>` : '';
    const q = `<div class="turn q">${ctx}${escapeHtml(ex.q)}</div>`;
    if (ex.error) return `${q}<div class="turn a error"><p>${escapeHtml(ex.error)}</p><button type="button" class="btn" data-retry="${i}">重试</button></div>`;
    const a = ex.a;
    if (!a) return `${q}<div class="turn a pending"><span class="dots" aria-label="正在思考"><i></i><i></i><i></i></span> 正在查找资料…</div>`;
    const body = renderAnswer(a.answer, (n) => `#${citeId(a, n)}`);
    const cites = a.citations.length ? `<ol class="cites">${a.citations.map((c) => citationHtml(a, c)).join('')}</ol>` : '';
    const NOT_COVERED: Record<string, string> = {
      spoiler: '为了不剧透你还没读到的章节，这个问题暂不回答。',
      out_of_scope: '这个问题超出了本站资料的范围。',
    };
    const notCovered = a.covered
      ? ''
      : `<p class="not-covered">${NOT_COVERED[a.not_covered_reason ?? ''] ?? '现有资料没有覆盖这个问题，以下回答仅供参考。'}</p>`;
    // How the spoiler limit shaped the answer; nothing to add when it was refused for spoilers.
    const spoil =
      !a.spoiler_applied || a.spoiler_applied.max_chapter === null || a.not_covered_reason === 'spoiler'
        ? ''
        : a.spoiler_applied.max_chapter === 0
          ? '<span>只用了不涉及剧情的资料</span>'
          : `<span>已避开第 ${a.spoiler_applied.max_chapter} 章之后的剧情</span>`;
    const foot = streaming
      ? ''
      : `<div class="a-foot">
          <span class="badge ai">AI 生成</span>
          <span>${escapeHtml(a.model.name)}${a.model.filing ? ` · ${escapeHtml(a.model.filing)}` : ''}</span>
          ${spoil}
          <span class="spacer"></span>
          <span class="a-actions">
            <button type="button" class="icon-btn" data-rate="up" data-i="${i}" aria-pressed="${ex.rated === 'up'}" title="有帮助">👍</button>
            <button type="button" class="icon-btn" data-rate="down" data-i="${i}" aria-pressed="${ex.rated === 'down'}" title="有问题">👎</button>
            <button type="button" class="icon-btn" data-copy="${i}" title="复制回答">复制</button>
          </span>
        </div>`;
    return `${q}<div class="turn a">${notCovered}<div class="a-body">${body}${streaming ? '<span class="caret"></span>' : ''}</div>${cites}${foot}</div>`;
  }

  function renderThread(streamingIndex = -1) {
    thread.innerHTML = history.map((ex, i) => exchangeHtml(ex, i, i === streamingIndex)).join('');
    $('[data-clear]').hidden = history.length === 0;
    suggestBox.hidden = history.length > 0;
  }

  const persist = () => saveSession('ask-thread', history.slice(-20));

  // ---- talking to the backend --------------------------------------------------------
  async function* sse(res: Response): AsyncGenerator<{ event: string; data: string }> {
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
      let cut: number;
      while ((cut = buf.indexOf('\n\n')) >= 0) {
        const raw = buf.slice(0, cut);
        buf = buf.slice(cut + 2);
        let event = 'message';
        const data: string[] = [];
        for (const line of raw.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
        }
        if (data.length) yield { event, data: data.join('\n') };
      }
    }
  }

  function errorText(status: number, retryAfter: string | null, message?: string): string {
    if (status === 429) return `提问太频繁了，请${retryAfter ? ` ${retryAfter} 秒` : '稍'}后再试。`;
    if (status === 400) return message || '这个问题无法处理，请换个说法。';
    return '问答服务暂时不可用，请稍后再试。';
  }

  async function ask(question: string, retryIndex?: number) {
    question = question.trim();
    if (!question || busy) return;
    busy = true;
    send.disabled = true;

    const turns: Turn[] = history
      .filter((h) => h.a)
      .slice(-ASK.historyTurns)
      .flatMap((h) => [
        { role: 'user' as const, content: h.q },
        { role: 'assistant' as const, content: h.a!.answer },
      ]);
    const ex: Exchange =
      retryIndex !== undefined ? { ...history[retryIndex], error: undefined, a: null } : { q: question, context, a: null };
    if (retryIndex !== undefined) history[retryIndex] = ex;
    else history.push(ex);
    const index = history.indexOf(ex);
    if (retryIndex === undefined) {
      context = null;
      saveSession('ask-context', null);
      renderContext();
      input.value = '';
    }
    renderThread();
    thread.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

    const body: AskRequest = {
      question: ex.q,
      scope,
      spoiler: scope === 'library' ? null : spoiler(),
      history: turns,
      context: ex.context,
      stream: true,
    };

    try {
      const res = await fetch(`${ASK.apiBase}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        let message: string | undefined;
        try {
          message = (await res.json())?.error?.message;
        } catch {
          /* ignore */
        }
        throw Object.assign(new Error('http'), { text: errorText(res.status, res.headers.get('Retry-After'), message) });
      }
      if ((res.headers.get('Content-Type') ?? '').includes('text/event-stream')) {
        const partial: AskResponse = {
          answer_id: '',
          answer: '',
          covered: true,
          citations: [],
          model: { name: '', provider: '', filing: null },
          ai_generated: true,
          spoiler_applied: body.spoiler,
        };
        ex.a = partial;
        let frame = 0;
        for await (const { event, data } of sse(res)) {
          const payload = JSON.parse(data);
          if (event === 'meta') {
            partial.answer_id = payload.answer_id;
            partial.model = payload.model;
          } else if (event === 'delta') partial.answer += payload.text;
          else if (event === 'citations') partial.citations = payload.citations;
          else if (event === 'done') {
            partial.covered = payload.covered;
            partial.not_covered_reason = payload.not_covered_reason ?? null;
            partial.spoiler_applied = payload.spoiler_applied ?? partial.spoiler_applied;
          } else if (event === 'error') throw Object.assign(new Error('sse'), { text: payload.message || errorText(500, null) });
          if (!frame) frame = requestAnimationFrame(() => ((frame = 0), renderThread(index)));
        }
        if (frame) cancelAnimationFrame(frame);
      } else {
        ex.a = (await res.json()) as AskResponse;
      }
    } catch (e) {
      ex.a = null;
      ex.error = (e as { text?: string }).text ?? '无法连接问答服务，请检查网络后重试。';
    } finally {
      busy = false;
      send.disabled = false;
      renderThread();
      persist();
    }
  }

  // ---- events ---------------------------------------------------------------------------
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void ask(input.value);
  });
  // On touch keyboards Enter is the only way to start a new line, so there it does not send.
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch) input.placeholder = input.placeholder.replace(/[（(][^）)]*Shift[^）)]*[）)]/, '').trim();
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touch) {
      e.preventDefault();
      void ask(input.value);
    }
  });

  thread.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    const retry = t.closest<HTMLButtonElement>('[data-retry]');
    if (retry) return void ask(history[Number(retry.dataset.retry)].q, Number(retry.dataset.retry));

    const copy = t.closest<HTMLButtonElement>('[data-copy]');
    if (copy) {
      const a = history[Number(copy.dataset.copy)].a!;
      const cites = a.citations.map((c) => `[${c.n}] ${c.title} ${c.url ?? ''}`).join('\n');
      return toast((await copyText(`${answerToText(a.answer)}\n\n${cites}\n（AI 生成，${a.model.name}）`)) ? '已复制' : '复制失败');
    }

    const rate = t.closest<HTMLButtonElement>('[data-rate]');
    if (rate) {
      const ex = history[Number(rate.dataset.i)];
      const rating = rate.dataset.rate as 'up' | 'down';
      if (!ex.a) return;
      let reasons: string[] | undefined;
      let comment: string | undefined;
      if (rating === 'down') {
        const dlg = $<HTMLDialogElement>('#rate-dlg');
        (dlg.querySelector('form') as HTMLFormElement).reset();
        dlg.showModal();
        const result = await new Promise<string>((r) => dlg.addEventListener('close', () => r(dlg.returnValue), { once: true }));
        if (result !== 'send') return;
        const fd = new FormData(dlg.querySelector('form')!);
        reasons = fd.getAll('reason') as string[];
        comment = (fd.get('comment') as string) || undefined;
      }
      ex.rated = rating;
      persist();
      renderThread();
      try {
        const res = await fetch(`${ASK.apiBase}/answers/${encodeURIComponent(ex.a.answer_id)}/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rating, reasons, comment }),
        });
        toast(res.ok ? '谢谢反馈！' : '反馈没有发送成功');
      } catch {
        toast('反馈没有发送成功');
      }
      return;
    }

    const ref = t.closest<HTMLAnchorElement>('.cite-ref');
    if (ref) {
      const target = document.getElementById(ref.getAttribute('href')!.slice(1));
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        target.classList.add('flash');
        window.setTimeout(() => target.classList.remove('flash'), 1500);
      }
    }
  });

  $('[data-clear]').addEventListener('click', () => {
    history = [];
    persist();
    renderThread();
    renderSuggestions();
  });

  // ---- service status -----------------------------------------------------------------
  fetch(`${ASK.apiBase}/health`)
    .then((r) => (r.ok ? (r.json() as Promise<Health>) : Promise.reject()))
    .then((h) => {
      statusLine.textContent = h.mock
        ? '当前连接的是开发用模拟后端，回答是固定的示例。'
        : h.status === 'ok'
          ? ''
          : '问答服务部分功能受限，回答可能不完整。';
      statusLine.hidden = !statusLine.textContent;
    })
    .catch(() => {
      statusLine.textContent = '问答服务暂时连接不上，可以先看看下面的常见问题。';
      statusLine.hidden = false;
    });

  // ---- start ------------------------------------------------------------------------------
  syncScope();
  renderContext();
  renderFaqs();
  renderThread();
  const q = params.get('q');
  if (q) {
    // Links like /ask/?q=… start a question once; don't repeat it on reload.
    window.history.replaceState(null, '', location.pathname);
    if (history[history.length - 1]?.q !== q) void ask(q);
  } else if (context) input.focus();
}
