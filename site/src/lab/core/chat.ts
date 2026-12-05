// The conversation around the core: input line, scope switch and spoiler dial, the streaming
// answer panel (text decodes in as tokens arrive), citations and quote cards, not-covered,
// refusal and error states. Drives whichever CoreView is showing.

import { ASK } from '../../config.ts';
import type { AskRequest, AskResponse, Citation, Turn } from '../../lib/api.ts';
import { load, save } from '../store.ts';
import { AskError, ask, type AskEvent } from './api.ts';
import { escapeHtml, renderAnswer } from './md.ts';
import { satellitesFor } from './field.ts';
import { errorTone, failTone, humMode, keyTick, lockTone, sparkTick, unlock } from './sound.ts';
import type { CoreData, CoreView, Mode, ScopeKey } from './types.ts';
import { SOURCE_LABEL } from './types.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const GLYPHS = '∴∵⊢⊨∀∃¬∧∨≡≠≈∞∂∇⊂⊃∈∉⇒⇔01';
const DONE = 123; // spoiler dial position meaning "finished"

const MODE_TEXT: Record<Mode, [string, string]> = {
  idle: ['待命', 'STANDBY'],
  listening: ['聆听', 'LISTENING'],
  thinking: ['检索证据', 'RETRIEVING EVIDENCE'],
  answering: ['生成中', 'STREAMING'],
  answered: ['已完成', 'COMPLETE'],
  insufficient: ['证据不足', 'INSUFFICIENT EVIDENCE'],
  refused: ['拒绝推测', 'BEYOND READING PROGRESS'],
  error: ['连接失败', 'LINK FAILURE'],
};

export interface ChatOptions {
  data: CoreData;
  frozen: boolean;
  getView(): CoreView;
}

export function createChat(o: ChatOptions) {
  const body = document.body;
  const form = $<HTMLFormElement>('cr-form');
  const input = $<HTMLInputElement>('cr-q');
  const send = $<HTMLButtonElement>('cr-send');
  const panel = $('cr-panel');
  const qEcho = $('cr-echo');
  const status = $('cr-status');
  const answerEl = $('cr-answer');
  const citesEl = $('cr-cites');
  const foot = $('cr-foot');
  const errBox = $('cr-err');
  const errText = $('cr-err-text');
  const suggest = $('cr-suggest');
  const scopeSeg = $('cr-scope');
  const dialWrap = $('cr-dial');
  const dial = $<HTMLInputElement>('cr-dial-input');
  const dialOut = $('cr-dial-out');
  const card = $('cr-card');
  const modeEl = $('cr-mode');

  let mode: Mode = 'idle';
  let scope: ScopeKey = (['hpmor', 'library', 'all'].includes(load('core:scope') ?? '') ? load('core:scope') : 'all') as ScopeKey;
  const savedDial = Number(load('core:spoiler') ?? 8);
  let spoiler: number | null = savedDial >= DONE ? null : Math.max(0, Math.min(122, savedDial || 0));
  let busy = false;
  let lastQ = '';
  let full = '';
  let shown = 0;
  let streamDone = false;
  let covered = true;
  let reason: string | null = null;
  let citations: Citation[] = [];
  let model: AskResponse['model'] | null = null;
  let sparkQueue = 0;
  let sparkWait = 0;
  let glyphT = 0;
  let glyphSeed = 1;
  let rendered = '';
  let turns: Turn[] = [];
  let pinned = false;
  let hideTimer = 0;
  let abort: AbortController | null = null;
  let cardAnchor: HTMLElement | null = null;
  const link = $('cr-card-link');

  const view = () => o.getView();

  function setMode(m: Mode) {
    mode = m;
    body.dataset.mode = m;
    view().setMode(m);
    humMode(m);
    const [zh, en] = MODE_TEXT[m];
    modeEl.innerHTML = `<b>${zh}</b><span>${en}</span>`;
    if (m === 'answered') status.innerHTML = `<b>${zh}</b><span>${citations.length} 条引证 · ${citations.length} CITATIONS</span>`;
    else status.innerHTML = `<b>${zh}</b><span>${en}</span>`;
  }

  // ---- scope and spoiler ------------------------------------------------------------------
  function syncScope() {
    scopeSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === scope)));
    dialWrap.hidden = scope === 'library';
    view().setScope(scope);
    save('core:scope', scope);
    renderSuggestions();
  }
  function syncDial() {
    dial.value = String(spoiler === null ? DONE : spoiler);
    dialOut.textContent = spoiler === null ? '已读完' : `CH-${String(spoiler).padStart(2, '0')}`;
    dial.style.setProperty('--p', String((spoiler === null ? DONE : spoiler) / DONE));
    view().setSpoiler(spoiler);
    save('core:spoiler', String(spoiler === null ? DONE : spoiler));
    renderSuggestions();
  }
  scopeSeg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-value]');
    if (!b) return;
    scope = b.dataset.value as ScopeKey;
    syncScope();
  });
  dial.addEventListener('input', () => {
    const v = Number(dial.value);
    spoiler = v >= DONE ? null : v;
    syncDial();
    keyTick();
  });

  function renderSuggestions() {
    const lvl = spoiler === null ? Infinity : spoiler;
    const list = ASK.suggestions.filter((s) => (scope === 'all' || s.scope === scope) && (s.minChapter === undefined || s.minChapter <= lvl));
    suggest.innerHTML = list.map((s) => `<button type="button" class="ui-btn" data-q="${escapeHtml(s.q)}" title="问这个问题">${escapeHtml(s.q)}</button>`).join('');
  }
  suggest.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-q]');
    if (b) void submit(b.dataset.q!);
  });

  // ---- answer rendering ---------------------------------------------------------------------
  const citeHref = (n: number) => `#cr-cite-${n}`;

  function glyphs(n: number) {
    let s = '';
    for (let i = 0; i < n; i++) {
      glyphSeed = (glyphSeed * 16807) % 2147483647;
      s += GLYPHS[glyphSeed % GLYPHS.length];
    }
    return s;
  }

  function paintAnswer() {
    const cut = Math.floor(shown);
    const tailN = Math.min(5, full.length - cut);
    const decoding = !(streamDone && cut >= full.length);
    let html = renderAnswer(full.slice(0, cut), citeHref);
    if (decoding) {
      const tail = `<span class="cr-tail">${escapeHtml(glyphs(Math.max(0, tailN)))}</span><span class="cr-caret"></span>`;
      html = /<\/(p|li|blockquote)>(<\/(ul|ol)>)?$/.test(html) ? html.replace(/(<\/(p|li|blockquote)>(<\/(ul|ol)>)?)$/, tail + '$1') : html + `<p>${tail}</p>`;
    }
    if (html !== rendered) {
      answerEl.innerHTML = html;
      rendered = html;
    }
  }

  function paintCites() {
    citesEl.innerHTML = citations
      .map((c) => {
        const tag = c.quote_zh ? `<em class="${c.quote_zh_reviewed ? 'is-rev' : 'is-ai'}">${c.quote_zh_reviewed ? '本站译文' : 'AI 译'}</em>` : '';
        return `<li><button type="button" data-cite="${c.n}" id="cr-cite-${c.n}"><i>[${c.n}]</i><b>${escapeHtml(labelOf(c))}</b><span>${escapeHtml(c.title)}</span>${tag}</button></li>`;
      })
      .join('');
    citesEl.hidden = citations.length === 0;
  }

  const labelOf = (c: Citation) => `${SOURCE_LABEL[c.source_type] ?? '资料'} ${String(c.n).padStart(2, '0')}`;

  function paintFoot() {
    if (!model) return void (foot.hidden = true);
    foot.hidden = false;
    foot.innerHTML = `<span class="cr-ai">AI 生成</span><span>${escapeHtml(model.name)}${model.filing ? ` · ${escapeHtml(model.filing)}` : ''}</span>`;
  }

  // ---- quote card ---------------------------------------------------------------------------
  function openCard(n: number, anchor?: HTMLElement | null, hover = false) {
    const c = citations.find((x) => x.n === n);
    if (!c) return;
    window.clearTimeout(hideTimer);
    if (!hover) pinned = true;
    view().highlight(n);
    const link = c.local_url || c.url;
    const where = [c.chapter ? `第 ${c.chapter} 章` : '', c.author ?? '', c.date ?? ''].filter(Boolean).join(' · ');
    card.innerHTML = `
      <div class="cr-card-head"><b>${escapeHtml(labelOf(c))}</b><span>SOURCE ${String(n).padStart(2, '0')} / ${String(citations.length).padStart(2, '0')}</span>
        <button type="button" class="cr-card-x" aria-label="关闭">×</button></div>
      <h3>${link ? `<a href="${escapeHtml(link)}"${c.local_url ? '' : ' target="_blank" rel="noopener nofollow"'}>${escapeHtml(c.title)}</a>` : escapeHtml(c.title)}</h3>
      ${where ? `<p class="cr-card-where">${escapeHtml(where)}</p>` : ''}
      ${c.quote_zh ? `<p class="cr-card-zh">${escapeHtml(c.quote_zh)}<em class="${c.quote_zh_reviewed ? 'is-rev' : 'is-ai'}">${c.quote_zh_reviewed ? '本站译文' : 'AI 译'}</em></p>` : ''}
      ${c.quote_en ? `<p class="cr-card-en" lang="en">${escapeHtml(c.quote_en)}</p>` : ''}
      <div class="cr-card-links">
        ${c.local_url ? `<a href="${escapeHtml(c.local_url)}">读本站译文 →</a>` : ''}
        ${c.url ? `<a href="${escapeHtml(c.url)}" target="_blank" rel="noopener nofollow">原文 ↗</a>` : ''}
      </div>`;
    card.hidden = false;
    card.classList.remove('is-in');
    void card.offsetWidth;
    card.classList.add('is-in');
    // Desktop: satellites dock the card in the left column, text markers beside the panel, with a
    // connector back to the anchor. Phones: a bottom sheet (CSS).
    cardAnchor = anchor ?? document.querySelector<HTMLElement>(`.cr-sat[data-n="${n}"]`) ?? panel;
    const r = cardAnchor.getBoundingClientRect();
    const cw = card.offsetWidth, ch = card.offsetHeight;
    const fromSat = cardAnchor.classList.contains('cr-sat');
    const pr = panel.getBoundingClientRect();
    let x = fromSat ? 28 : pr.left - cw - 28;
    let y = fromSat ? Math.max(190, Math.min(innerHeight - ch - 140, r.top - ch / 2)) : r.top + r.height / 2 - ch / 2;
    x = Math.max(16, Math.min(innerWidth - cw - 16, x));
    y = Math.max(76, Math.min(innerHeight - ch - 16, y));
    card.style.setProperty('--x', `${x}px`);
    card.style.setProperty('--y', `${y}px`);
    placeLink();
    citesEl.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.cite === String(n)));
  }
  /** Connector from the open card to its anchor; satellites move, so this runs every frame. */
  function placeLink() {
    if (card.hidden || !cardAnchor || matchMedia('(max-width: 759px), (max-aspect-ratio: 4/5)').matches) return void (link.hidden = true);
    const a = cardAnchor.getBoundingClientRect();
    const sat = cardAnchor.classList.contains('cr-sat');
    const ax = sat ? a.left : a.left, ay = sat ? a.top : a.top + a.height / 2;
    const c = card.getBoundingClientRect();
    const bx = Math.max(c.left, Math.min(c.right, ax)), by = Math.max(c.top, Math.min(c.bottom, ay));
    const len = Math.hypot(ax - bx, ay - by);
    link.hidden = len < 4;
    link.style.width = `${len}px`;
    link.style.transform = `translate(${bx}px, ${by}px) rotate(${Math.atan2(ay - by, ax - bx)}rad)`;
  }
  function closeCard() {
    card.hidden = true;
    link.hidden = true;
    cardAnchor = null;
    pinned = false;
    view().highlight(null);
    citesEl.querySelectorAll('button').forEach((b) => b.classList.remove('is-active'));
  }
  card.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.cr-card-x')) closeCard();
  });
  card.addEventListener('pointerenter', () => window.clearTimeout(hideTimer));
  card.addEventListener('pointerleave', () => !pinned && (hideTimer = window.setTimeout(closeCard, 350)));
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeCard());
  document.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (!card.hidden && !t.closest('#cr-card, .cr-sat, [data-cite], .cite-ref')) closeCard();
  });

  function onRef(e: Event, hover: boolean) {
    const t = (e.target as HTMLElement).closest<HTMLElement>('.cite-ref, [data-cite]');
    if (!t) return;
    e.preventDefault();
    openCard(Number(t.dataset.cite), t, hover);
  }
  answerEl.addEventListener('click', (e) => onRef(e, false));
  citesEl.addEventListener('click', (e) => onRef(e, false));
  answerEl.addEventListener('pointerover', (e) => (e as PointerEvent).pointerType === 'mouse' && onRef(e, true));
  answerEl.addEventListener('pointerout', (e) => {
    if ((e.target as HTMLElement).closest('.cite-ref') && !pinned) hideTimer = window.setTimeout(closeCard, 350);
  });

  /** Satellite label clicked or hovered (from the view). */
  function satellite(n: number, el: HTMLElement, hover: boolean) {
    if (hover && pinned) return;
    openCard(n, el, hover);
    if (hover) el.addEventListener('pointerleave', () => !pinned && (hideTimer = window.setTimeout(closeCard, 350)), { once: true });
  }

  // ---- asking -------------------------------------------------------------------------------
  function begin(q: string) {
    lastQ = q;
    full = '';
    shown = 0;
    streamDone = false;
    covered = true;
    reason = null;
    citations = [];
    model = null;
    rendered = '';
    sparkQueue = 0;
    closeCard();
    view().clearSatellites();
    panel.hidden = false;
    body.classList.add('has-panel');
    view().setLayout(true);
    qEcho.textContent = q;
    answerEl.innerHTML = '';
    citesEl.hidden = true;
    foot.hidden = true;
    errBox.hidden = true;
    panel.classList.remove('is-error', 'is-amber');
    setMode('thinking');
  }

  function handle(e: AskEvent) {
    if (e.event === 'meta') {
      model = e.data.model;
    } else if (e.event === 'delta') {
      if (mode === 'thinking') setMode('answering');
      full += e.data.text;
      sparkQueue++;
    } else if (e.event === 'citations') {
      citations = e.data.citations;
      paintCites();
      if (citations.length) view().detach(satellitesFor(o.data, citations));
    } else if (e.event === 'done') {
      covered = e.data.covered;
      reason = e.data.not_covered_reason ?? null;
      streamDone = true;
      view().resolve(covered);
      if (!covered) failTone();
      if (!covered && !citations.length && !isRefusal()) view().probe?.();
    }
  }

  /** Uses not_covered_reason when the backend sends it; otherwise falls back to a text heuristic. */
  function isRefusal() {
    if (reason) return reason === 'spoiler';
    return !covered && citations.length === 0 && scope !== 'library' && spoiler !== null && /剧透|还没读到|进度/.test(full);
  }

  function finish() {
    if (busy) return;
    if (mode === 'thinking' || mode === 'answering') {
      const m: Mode = covered ? 'answered' : isRefusal() ? 'refused' : 'insufficient';
      panel.classList.toggle('is-amber', !covered);
      setMode(m);
      paintFoot();
    }
  }

  function fail(err: AskError) {
    full = '';
    streamDone = true;
    view().clearSatellites();
    answerEl.innerHTML = '';
    rendered = '';
    errText.textContent = err.text;
    errBox.hidden = false;
    panel.classList.add('is-error');
    setMode('error');
    errorTone();
  }

  async function submit(q: string) {
    q = q.trim();
    if (!q || busy) return;
    unlock();
    busy = true;
    send.disabled = true;
    input.value = '';
    input.blur();
    begin(q);
    const req: AskRequest = {
      question: q,
      scope,
      spoiler: scope === 'library' ? null : { work: ASK.works[0]?.key ?? 'hpmor', max_chapter: spoiler },
      history: turns.slice(-ASK.historyTurns * 2),
      context: null,
      stream: true,
    };
    abort = new AbortController();
    try {
      await ask(req, handle, abort.signal);
      streamDone = true;
      turns.push({ role: 'user', content: q }, { role: 'assistant', content: full });
    } catch (e) {
      fail(e instanceof AskError ? e : new AskError('无法连接推理核心，请检查网络后重试。'));
    } finally {
      busy = false;
      send.disabled = false;
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void submit(input.value);
  });
  $('cr-retry').addEventListener('click', () => void submit(lastQ));
  input.addEventListener('input', () => {
    unlock();
    if (busy) return;
    view().keystroke();
    keyTick();
    if (mode !== 'listening') setMode('listening');
  });
  input.addEventListener('blur', () => mode === 'listening' && setMode(panel.hidden ? 'idle' : 'answered'));

  /** Per frame: decode text, release queued sparks, settle the mode when everything is shown. */
  function step(dt: number) {
    if (mode === 'listening' && document.activeElement !== input && !o.frozen) setMode('idle');
    if (full.length > shown) {
      const behind = full.length - shown;
      shown = Math.min(full.length, shown + dt * (34 + behind * 2.2));
    }
    glyphT += dt;
    if (glyphT > 0.06) {
      glyphT = 0;
      if (mode === 'answering' || (streamDone && shown < full.length)) paintAnswer();
    }
    sparkWait -= dt;
    while (sparkQueue > 0 && sparkWait <= 0) {
      sparkQueue--;
      sparkWait += 0.035;
      const caret = answerEl.querySelector('.cr-caret') ?? answerEl;
      const r = caret.getBoundingClientRect();
      view().spark(r.left + 4, r.top + r.height / 2);
      sparkTick();
    }
    if (sparkQueue === 0) sparkWait = Math.max(sparkWait, 0);
    if (!card.hidden) placeLink();
    if (streamDone && !busy && shown >= full.length && (mode === 'thinking' || mode === 'answering')) {
      paintAnswer();
      finish();
    }
  }

  syncScope();
  syncDial();
  setMode('idle');

  return {
    begin,
    handle,
    fail,
    step,
    satellite,
    openCard,
    lock(n: number, ok: boolean) {
      if (ok) lockTone(n);
    },
    /** For shots: set controls without user input. */
    configure(s: ScopeKey, ch: number | null) {
      scope = s;
      spoiler = ch;
      syncScope();
      syncDial();
    },
    /** For shots: show everything received so far immediately (or up to a fraction). */
    reveal(fraction = 1) {
      shown = Math.floor(full.length * fraction);
      paintAnswer();
    },
    /** For shots: mark the stream finished without a live request. */
    settle() {
      streamDone = true;
      busy = false;
    },
    get mode() {
      return mode;
    },
    resync() {
      syncScope();
      syncDial();
      view().setMode(mode);
      view().setLayout(!panel.hidden);
    },
  };
}

export type Chat = ReturnType<typeof createChat>;
