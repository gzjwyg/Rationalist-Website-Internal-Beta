// Paragraph comments and page ("chapter") comments on reading pages (api/openapi.yaml, Comments).
//
// - Every paragraph gets a small comment button in the right margin: a number when it has
//   comments, a faint "+" on hover otherwise. It opens a side drawer (a bottom sheet on phones)
//   with that paragraph's thread.
// - The 讨论 section at the end of the page holds comments about the whole piece.
// - Reading needs no account; writing needs login and level 1. A locked action says what is
//   missing instead of failing.
// - Unsent text is kept per composer for the tab (sessionStorage), so a reload, a login or a
//   closed drawer doesn't lose it.
// - Every comment has a link: ?c=<id>#p-N for a paragraph comment, ?c=<id>#discuss for a page
//   comment. Opening one opens the right thread, scrolls to the comment and highlights it.
// Without a backend (a static deployment) the summary request fails and the UI stays hidden.

import { api, ApiFailure } from './http.ts';
import { getMe, hasAccount, login } from './account.ts';
import { renderComment } from './mdlite.ts';
import { copyText, escapeHtml, loadSession, plainText, saveSession, toast } from './store.ts';
import { status } from './progress.ts';
import { levelRule, nextStep, RULES } from '../lib/progression.ts';
import type { Comment, CommentSummary, Me } from '../lib/api.ts';

const COMMENT_LEVEL = RULES.levels.find((l) => l.unlocks.includes('comment'))?.level ?? 1;

function ago(iso: string): string {
  const t = Date.parse(iso);
  const s = (Date.now() - t) / 1000;
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} 天前`;
  return new Date(t).toISOString().slice(0, 10);
}

export function initComments(reader: HTMLElement) {
  const piece = reader.dataset.key;
  const discuss = reader.querySelector<HTMLElement>('[data-discuss]');
  if (!piece || !discuss) return;
  const blocks = [...reader.querySelectorAll<HTMLElement>('.blocks > .blk:not(.fn-blk)')];
  let summary: CommentSummary | null = null;
  let me: Me | null = null;

  // ---- what the reader may do --------------------------------------------------------------

  /** null when the reader may write; otherwise the HTML of the explanation and its action. */
  async function writeBlocker(): Promise<string | null> {
    me = await getMe();
    if (!me) return `<p>登录后即可参与讨论。</p><button class="btn primary" type="button" data-login>登录 / 注册</button>`;
    if (me.level >= COMMENT_LEVEL) return null;
    const st = await status();
    const step = nextStep(st.xp, st.level);
    const need = levelRule(COMMENT_LEVEL);
    const missing = step && step.rule.level <= COMMENT_LEVEL ? `，还差 ${step.xpMissing} 经验` : '';
    return `<p>发表评论需要达到 <b>L${COMMENT_LEVEL} ${escapeHtml(need.zh)}</b>${missing}。读完一篇文章、每天来看看或在实验室做一道校准题都能获得经验。</p><a class="btn" href="/me/">查看我的进度</a>`;
  }

  async function composer(block: string | null, fp: string | null, parent: string | null, onPosted: (c: Comment) => void): Promise<HTMLElement> {
    const box = document.createElement('div');
    box.className = 'cmt-compose';
    const blocker = await writeBlocker();
    if (blocker) {
      box.classList.add('is-locked');
      box.innerHTML = blocker;
      // Logging in fires rw:account, which re-renders the composers.
      box.querySelector('[data-login]')?.addEventListener('click', () => void login('登录后可以发表段落评论和章节评论。'));
      return box;
    }
    box.innerHTML = `
      <textarea class="input" maxlength="2000" rows="${parent ? 2 : 3}" placeholder="${parent ? '回复…' : block ? '对这一段说点什么…' : '说说你对这一篇的看法…'}"></textarea>
      <div class="cmt-compose-bar"><small>支持 **粗体**、*斜体*、链接。请友善，避免剧透后文。</small><span data-count>0 / 2000</span><button class="btn primary" type="button">${parent ? '回复' : '发表'}</button></div>
      <p class="cmt-status" role="status"></p>`;
    const ta = box.querySelector('textarea')!;
    const btn = box.querySelector<HTMLButtonElement>('.btn.primary')!;
    const msg = box.querySelector<HTMLElement>('.cmt-status')!;
    const count = () => (box.querySelector('[data-count]')!.textContent = `${ta.value.length} / 2000`);
    const draftKey = `draft:${piece}:${block ?? 'page'}:${parent ?? 'top'}`;
    ta.value = loadSession(draftKey, '');
    count();
    ta.addEventListener('input', () => {
      count();
      saveSession(draftKey, ta.value || null);
    });
    btn.addEventListener('click', async () => {
      const body = ta.value.trim();
      if (!body) return void (msg.textContent = '内容不能为空。');
      btn.disabled = true;
      msg.textContent = '';
      try {
        const c = await api<Comment>('/comments', { body: { piece, block, fingerprint: fp, parent_id: parent, body } });
        ta.value = '';
        count();
        saveSession(draftKey, null);
        saveSession('sp', null);
        toast(c.status === 'pending' ? '已提交，审核通过后其他人可见' : '评论已发表');
        onPosted(c);
      } catch (e) {
        const f = e as ApiFailure;
        msg.textContent = f.code === 'level_required' ? `发表评论需要达到 L${f.requiredLevel ?? COMMENT_LEVEL}。` : f.message;
      } finally {
        btn.disabled = false;
      }
    });
    return box;
  }

  // One live composer each in the drawer and the discussion; re-rendered after login.
  let drawerComposer: (() => Promise<void>) | null = null;
  let discussComposer: (() => Promise<void>) | null = null;
  function refreshComposers() {
    if (!drawer.hidden) void drawerComposer?.();
    void discussComposer?.();
    document.querySelectorAll('.cmt-replies > .cmt-compose').forEach((x) => x.remove());
  }

  // ---- rendering a thread ---------------------------------------------------------------------

  function item(c: Comment, top: boolean, block: string | null, fp: string | null, overview = false): HTMLElement {
    const el = document.createElement('article');
    el.className = 'cmt';
    el.dataset.id = c.id;
    const flags = [
      c.edited ? '<span class="cmt-flag">已编辑</span>' : '',
      c.stale ? '<span class="cmt-flag" title="这条评论写于这一段修改之前">针对旧版本</span>' : '',
      c.status === 'pending' ? '<span class="cmt-flag is-pending">待审核 · 仅你可见</span>' : '',
    ].join('');
    const rule = levelRule(c.author.level);
    el.innerHTML =
      c.status === 'deleted'
        ? `<p class="cmt-deleted">此评论已删除</p>`
        : `<header>${overview && c.block ? `<a class="cmt-where" href="#${c.block}">第 ${c.block.slice(2)} 段</a>` : ''}<b>${escapeHtml(c.author.name)}</b><span class="lv-tag" data-material="${rule.material}" title="${escapeHtml(rule.zh)}">L${c.author.level}</span><time datetime="${c.created}">${ago(c.created)}</time>${flags}</header>
           <div class="cmt-body">${renderComment(c.body)}</div>
           <footer>
             <button type="button" class="cmt-act" data-vote aria-pressed="${c.my_vote === 1}" aria-label="点赞">▲ <span>${c.votes || ''}</span></button>
             ${top ? '<button type="button" class="cmt-act" data-reply>回复</button>' : ''}
             ${c.status === 'visible' ? '<button type="button" class="cmt-act" data-link title="复制这条评论的链接">链接</button>' : ''}
             ${c.mine ? '<button type="button" class="cmt-act" data-delete>删除</button>' : '<button type="button" class="cmt-act" data-report>举报</button>'}
           </footer>`;
    if (top) {
      const replies = document.createElement('div');
      replies.className = 'cmt-replies';
      for (const r of c.replies ?? []) replies.append(item(r, false, block, fp));
      el.append(replies);
    }
    el.querySelector('[data-vote]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      if (!hasAccount() && !(await login('登录后可以为评论点赞。'))) return;
      try {
        const r = await api<{ votes: number; my_vote: 0 | 1 }>(`/comments/${encodeURIComponent(c.id)}/vote`, { body: { value: c.my_vote ? 0 : 1 } });
        c.my_vote = r.my_vote;
        c.votes = r.votes;
        b.setAttribute('aria-pressed', String(r.my_vote === 1));
        b.querySelector('span')!.textContent = r.votes ? String(r.votes) : '';
      } catch (err) {
        toast((err as Error).message);
      }
    });
    el.querySelector('[data-reply]')?.addEventListener('click', async () => {
      const replies = el.querySelector<HTMLElement>('.cmt-replies')!;
      if (replies.querySelector('.cmt-compose')) return;
      const box = await composer(block, fp, c.id, (r) => {
        replies.insertBefore(item(r, false, block, fp), box);
        box.remove();
        bump(block, 1);
      });
      replies.append(box);
      box.querySelector('textarea')?.focus();
    });
    el.querySelector('[data-link]')?.addEventListener('click', async () => {
      const url = `${location.origin}${location.pathname}?c=${encodeURIComponent(c.id)}#${block ?? 'discuss'}`;
      if (await copyText(url)) toast('链接已复制');
      else prompt('复制这条评论的链接：', url);
    });
    el.querySelector('[data-delete]')?.addEventListener('click', async () => {
      if (!confirm('删除这条评论？')) return;
      try {
        await api(`/comments/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
        el.querySelector('header')?.remove();
        el.querySelector('footer')?.remove();
        el.querySelector('.cmt-body')!.outerHTML = '<p class="cmt-deleted">此评论已删除</p>';
        bump(block, -1);
      } catch (err) {
        toast((err as Error).message);
      }
    });
    el.querySelector('[data-report]')?.addEventListener('click', async () => {
      if (!hasAccount() && !(await login('登录后可以举报评论。'))) return;
      const reason = prompt('举报原因：spam 广告 / abuse 人身攻击 / spoiler 剧透 / illegal 违法 / other 其他', 'spoiler');
      if (!reason) return;
      const r = ['spam', 'abuse', 'spoiler', 'illegal'].includes(reason.trim()) ? reason.trim() : 'other';
      try {
        await api(`/comments/${encodeURIComponent(c.id)}/report`, { body: { reason: r, note: reason.slice(0, 500) } });
        toast('已举报，谢谢你');
      } catch (err) {
        toast((err as Error).message);
      }
    });
    return el;
  }

  /** Loads the next page of a thread; resolves false when there is none or it failed. */
  type LoadMore = () => Promise<boolean>;

  async function thread(container: HTMLElement, query: string, block: string | null, fp: string | null, empty: string, overview = false): Promise<LoadMore> {
    container.innerHTML = '<p class="cmt-empty">加载中…</p>';
    type Page = { items: Comment[]; next_cursor: string | null };
    const url = (cursor?: string) => `/comments?piece=${encodeURIComponent(piece!)}${query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    // A page at a time; "加载更多" (or a shared link looking for its comment) fetches the next one.
    let cursor: string | null = null;
    let more: HTMLButtonElement | null = null;
    const loadMore: LoadMore = async () => {
      const btn = more;
      if (!cursor || !btn || btn.disabled) return false;
      btn.disabled = true;
      btn.textContent = '加载中…';
      try {
        const next = await api<Page>(url(cursor));
        btn.remove();
        append(next);
        return true;
      } catch (e) {
        btn.disabled = false;
        btn.textContent = '加载更多';
        toast((e as Error).message);
        return false;
      }
    };
    const append = (res: Page) => {
      for (const c of res.items) container.append(item(c, true, c.block ?? block, fp, overview));
      cursor = res.next_cursor;
      more = null;
      if (!cursor) return;
      more = document.createElement('button');
      more.type = 'button';
      more.className = 'btn cmt-more';
      more.textContent = '加载更多';
      more.addEventListener('click', () => void loadMore());
      container.append(more);
    };
    try {
      const res = await api<Page>(url());
      container.innerHTML = '';
      if (!res.items.length) container.innerHTML = `<p class="cmt-empty">${empty}</p>`;
      append(res);
    } catch (e) {
      container.innerHTML = `<p class="cmt-empty">${escapeHtml((e as Error).message)}</p>`;
    }
    return loadMore;
  }

  // ---- counts and paragraph buttons ------------------------------------------------------------

  function bump(block: string | null, by: number) {
    if (!summary) return;
    summary.total += by;
    if (block) summary.by_block[block] = Math.max(0, (summary.by_block[block] ?? 0) + by);
    else summary.page = Math.max(0, summary.page + by);
    paintCounts();
  }

  function paintCounts() {
    if (!summary) return;
    for (const blk of blocks) {
      const btn = blk.querySelector<HTMLButtonElement>(':scope > .blk-cmt');
      if (!btn) continue;
      const n = summary.by_block[blk.id] ?? 0;
      btn.textContent = n ? String(n) : '+';
      btn.classList.toggle('has', n > 0);
      btn.setAttribute('aria-label', n ? `第 ${blk.dataset.n} 段：${n} 条评论` : `评论第 ${blk.dataset.n} 段`);
    }
    const head = discuss!.querySelector('[data-discuss-count]');
    if (head) head.textContent = summary.total ? `${summary.total} 条` : '';
    const para = summary.total - summary.page;
    const all = discuss!.querySelector<HTMLButtonElement>('[data-all-paragraphs]');
    if (all) {
      all.hidden = para <= 0;
      all.textContent = `查看全部 ${para} 条段落评论`;
    }
  }

  // ---- the drawer ------------------------------------------------------------------------------

  const drawer = document.createElement('aside');
  drawer.className = 'cmt-drawer';
  drawer.hidden = true;
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-label', '段落评论');
  drawer.innerHTML = `
    <header><h2 data-title>段落评论</h2><button type="button" class="icon-btn" data-close aria-label="关闭">✕</button></header>
    <blockquote data-quote></blockquote>
    <div class="cmt-list" data-list></div>
    <div data-compose></div>`;
  document.body.append(drawer);
  let openBlock: HTMLElement | null = null;

  const closeDrawer = () => {
    drawer.hidden = true;
    openBlock?.classList.remove('cmt-open');
    openBlock = null;
  };
  drawer.querySelector('[data-close]')!.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && !drawer.hidden && closeDrawer());
  // A click elsewhere on the page closes it (a paragraph's own button opens that paragraph instead).
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (drawer.hidden || drawer.contains(t) || t.closest('.blk-cmt, .menu, dialog, [data-all-paragraphs]')) return;
    closeDrawer();
  });

  async function openFor(blk: HTMLElement | null): Promise<LoadMore> {
    openBlock?.classList.remove('cmt-open');
    openBlock = blk;
    blk?.classList.add('cmt-open');
    drawer.hidden = false;
    const title = drawer.querySelector('[data-title]')!;
    const quote = drawer.querySelector<HTMLElement>('[data-quote]')!;
    const list = drawer.querySelector<HTMLElement>('[data-list]')!;
    const slot = drawer.querySelector<HTMLElement>('[data-compose]')!;
    slot.replaceChildren();
    if (!blk) {
      title.textContent = '全部段落评论';
      quote.hidden = true;
      drawerComposer = null;
      return thread(list, '&block=paragraphs', null, null, '还没有段落评论。', true);
    }
    title.textContent = `第 ${blk.dataset.n} 段 · 评论`;
    const text = plainText(blk.querySelector<HTMLElement>(':scope > .zh') ?? blk.querySelector<HTMLElement>(':scope > .en'));
    quote.hidden = false;
    quote.textContent = text.length > 120 ? text.slice(0, 120) + '…' : text;
    const fp = blk.dataset.fp ?? null;
    const loadMore = await thread(list, `&block=${blk.id}`, blk.id, fp, '这一段还没有评论，来写第一条。');
    // Build first, then swap, so overlapping refreshes never leave two composers.
    drawerComposer = async () => {
      const box = await composer(blk.id, fp, null, (c) => {
        list.querySelector('.cmt-empty')?.remove();
        list.prepend(item(c, true, blk.id, fp));
        bump(blk.id, 1);
      });
      if (openBlock === blk) slot.replaceChildren(box);
    };
    await drawerComposer();
    slot.querySelector('textarea')?.focus({ preventScroll: true });
    return loadMore;
  }

  document.addEventListener('rw:comment-block', (e) => void openFor((e as CustomEvent<HTMLElement>).detail));
  // From the selection bar (reader/index.ts): the paragraph's comments, with the selected words quoted
  // at the top of the reader's comment (kept with any draft they had started).
  document.addEventListener('rw:comment-quote', (e) => {
    const { blk, quote } = (e as CustomEvent<{ blk: HTMLElement; quote: string }>).detail;
    void openFor(blk).then(() => {
      const ta = drawer.querySelector<HTMLTextAreaElement>('[data-compose] textarea');
      if (!ta) return;
      const q = `> ${quote.replace(/\s+/g, ' ').trim()}\n\n`;
      if (!ta.value.startsWith(q)) ta.value = (q + ta.value).slice(0, 2000);
      ta.dispatchEvent(new Event('input'));
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(ta.value.length, ta.value.length);
    });
  });

  // ---- the page discussion -------------------------------------------------------------------

  async function renderDiscuss(sort: 'new' | 'top'): Promise<LoadMore> {
    const list = discuss!.querySelector<HTMLElement>('[data-discuss-list]')!;
    const slot = discuss!.querySelector<HTMLElement>('[data-discuss-compose]')!;
    discussComposer = async () => {
      const box = await composer(null, null, null, (c) => {
        list.querySelector('.cmt-empty')?.remove();
        list.prepend(item(c, true, null, null));
        bump(null, 1);
      });
      slot.replaceChildren(box);
    };
    const [, loadMore] = await Promise.all([discussComposer(), thread(list, `&block=page&sort=${sort}`, null, null, '还没有人讨论这一篇。')]);
    return loadMore;
  }

  // ---- landing on a shared comment link --------------------------------------------------------

  /** Opens the thread a ?c=<id> link points to, then scrolls to the comment and highlights it. */
  async function land(id: string) {
    const hash = location.hash.slice(1);
    const blk = /^p-\d+$/.test(hash) ? (blocks.find((b) => b.id === hash) ?? null) : null;
    const container = blk ? drawer.querySelector<HTMLElement>('[data-list]')! : discuss!.querySelector<HTMLElement>('[data-discuss-list]')!;
    const loadMore = blk ? await openFor(blk) : await renderDiscuss('new');
    const find = () => container.querySelector<HTMLElement>(`.cmt[data-id="${CSS.escape(id)}"]`);
    let el = find();
    // A comment several pages down: fetch a few more pages before giving up.
    for (let i = 0; !el && i < 5 && (await loadMore()); i++) el = find();
    if (!el) return toast('没有找到这条评论，可能已被删除或还在审核中。');
    const target = el;
    const smooth = matchMedia('(prefers-reduced-motion: no-preference)').matches;
    target.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.classList.add('is-target');
    window.setTimeout(() => target.classList.remove('is-target'), 2600);
  }

  // ---- start: only once the backend answers ------------------------------------------------------

  async function start() {
    try {
      summary = await api<CommentSummary>(`/comments/summary?piece=${encodeURIComponent(piece!)}`);
    } catch {
      discuss!.querySelector<HTMLElement>('[data-discuss-list]')!.innerHTML = '<p class="cmt-empty">评论功能暂不可用。</p>';
      return;
    }
    discuss!.classList.add('is-ready');
    for (const blk of blocks) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'blk-cmt';
      btn.dataset.pagefindIgnore = '';
      btn.addEventListener('click', () => void openFor(blk));
      blk.append(btn);
    }
    paintCounts();
    discuss!.querySelector('[data-all-paragraphs]')?.addEventListener('click', () => void openFor(null));
    for (const b of discuss!.querySelectorAll<HTMLButtonElement>('[data-sort]'))
      b.addEventListener('click', () => {
        discuss!.querySelectorAll('[data-sort]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        void renderDiscuss(b.dataset.sort as 'new' | 'top');
      });
    document.addEventListener('rw:account', () => {
      refreshComposers();
    });
    const shared = new URLSearchParams(location.search).get('c');
    // A shared page comment renders the discussion itself; otherwise it loads when it comes near
    // the viewport.
    if (!shared || /^p-\d+$/.test(location.hash.slice(1))) {
      const io = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void renderDiscuss('new');
      }, { rootMargin: '600px 0px' });
      io.observe(discuss!);
    }
    if (shared) void land(shared);
    else if (location.hash === '#discuss') discuss!.scrollIntoView();
  }

  window.setTimeout(() => void start(), 400);
}
