// Settling a piece (结算), the game feedback on reading pages (docs/PROGRESSION.md):
// - the ring in the reader bar: outer arc = how far you have read (to 90%), inner arc = real reading
//   time (to what the piece needs); it turns gold with ✓ when the piece counts
// - the completion panel after the text: before, the rewards on offer and what is still needed;
//   after, the XP by part, skill points gained (with rank-ups) and what to read next
// - the XP flies from where you are to the level chip in the header

import { escapeHtml as esc, getProgress } from './store.ts';
import { hasRead } from './progress.ts';
import type { Credit, PieceFacts } from './progress.ts';
import { markChallenges } from './challenge.ts';
import { difficultyRule, readXpParts, skillById, skillPoints, skillRank } from '../lib/progression.ts';
import type { Difficulty } from '../lib/progression.ts';
import type { NextItem } from '../lib/next.ts';

interface Options {
  facts: PieceFacts;
  /** Podcast episodes count minutes played instead of blocks and reading time. */
  episode: boolean;
  /** Reading seconds the piece needs to count. */
  needed: number;
  /** Blocks to reach (90% of the piece). */
  reach: number;
  next: NextItem[];
  unit: string;
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export function initSettle(o: Options) {
  const ring = document.querySelector<HTMLButtonElement>('[data-settle]');
  const panel = document.querySelector<HTMLElement>('[data-clear]');
  const body = panel?.querySelector<HTMLElement>('[data-clear-body]');
  const nextBox = panel?.querySelector<HTMLElement>('[data-clear-next]');
  const parts = readXpParts(o.facts.chars, o.facts.d);
  const offer = o.episode ? null : parts.base + parts.length + parts.difficulty;
  const pts = skillPoints(o.facts.d);
  let done: 'credited' | 'before' | null = hasRead(o.facts.key) ? 'before' : null;
  let lastMilestone = 0;
  let a = 0; // reach 0–1
  let b = 0; // time 0–1
  let detail = '';
  let listening = false;

  // ---- the ring
  function paintRing() {
    if (!ring) return;
    ring.style.setProperty('--a', String(done ? 1 : a));
    ring.style.setProperty('--b', String(done ? 1 : b));
    ring.classList.toggle('is-done', !!done);
    const xp = ring.querySelector<HTMLElement>('[data-settle-xp]')!;
    xp.textContent = done === 'before' ? '已读' : done ? '✓ 结算' : offer ? `+${offer}` : '结算';
    ring.title = done === 'before' ? `之前已经读完并结算过这${o.unit}` : done ? `这${o.unit}已结算` : `结算进度：${detail}。点一下看奖励`;
    ring.setAttribute('aria-label', `${xp.textContent}：${ring.title}`);
    // A small pulse at 25 / 50 / 75%.
    const m = Math.floor(Math.min(a, b) * 4);
    if (!done && m > lastMilestone && m < 4) {
      lastMilestone = m;
      ring.classList.remove('is-pulse');
      void ring.offsetWidth;
      ring.classList.add('is-pulse');
    }
  }
  ring?.addEventListener('click', () => panel?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' }));

  // ---- the panel
  const skillChips = () =>
    o.facts.skills
      .map((id) => skillById.get(id))
      .filter(Boolean)
      .map((s) => `<span class="clear-skill">${esc(s!.zh)} <b>+${pts}</b></span>`)
      .join('');
  const dr = difficultyRule(o.facts.d as Difficulty);
  const diffLine = `<span class="diff d-${o.facts.d}"><span class="diff-stars" aria-hidden="true">${'★'.repeat(o.facts.d)}<i>${'★'.repeat(5 - o.facts.d)}</i></span><span class="diff-label">${dr.zh}</span></span>`;

  function bar(label: string, frac: number, text: string) {
    return `<div class="clear-req${frac >= 1 ? ' is-met' : ''}"><span>${label}</span><span class="clear-bar"><i style="width:${Math.round(Math.min(1, frac) * 100)}%"></i></span><span class="clear-val">${frac >= 1 ? '✓' : text}</span></div>`;
  }

  function paintPreview(reqs: string) {
    if (!body || done === 'credited') return;
    if (done === 'before') {
      body.innerHTML = `<p class="clear-before">✓ 你之前已经读完并结算过这${o.unit}。</p>`;
      return;
    }
    body.innerHTML = `<div class="clear-offer">
        <div class="clear-prize"><span class="clear-kicker">完成奖励</span><b>${offer ? `+${offer}` : '按收听分钟'}</b><span>经验</span></div>
        <div class="clear-what">${diffLine}${o.facts.skills.length ? `<div class="clear-skills">${skillChips()}</div>` : ''}</div>
      </div>
      <div class="clear-reqs">${reqs}</div>`;
  }

  function celebrate(c: Credit) {
    done = 'credited';
    paintRing();
    if (!body) return;
    body.innerHTML = `<div class="clear-win">
        <p class="clear-kicker">${o.unit === '期' ? '收听完成' : '阅读完成'} · 已结算</p>
        <p class="clear-total"><b data-count="${c.xp}">+0</b> 经验</p>
        <ul class="clear-parts">${c.parts.map((p) => `<li><span>${esc(p.label)}</span><b>+${p.xp}</b></li>`).join('')}</ul>
        ${c.gains.length ? `<ul class="clear-gains">${c.gains.map(gainRow).join('')}</ul>` : ''}
      </div>`;
    panel!.classList.add('is-won');
    countUp(body.querySelector<HTMLElement>('[data-count]')!, c.xp);
    requestAnimationFrame(() => body.querySelectorAll<HTMLElement>('.clear-gain i[data-to]').forEach((i) => (i.style.width = i.dataset.to!)));
    fly(c.xp);
    navigator.vibrate?.(18);
  }

  function gainRow(g: Credit['gains'][number]) {
    const s = skillById.get(g.id);
    const r0 = skillRank(g.before);
    const r1 = skillRank(g.after);
    const up = r1.rank > r0.rank;
    // The bar shows the same thing as the label beside it: points out of the next rank's threshold.
    const share = (n: number) => (r1.next ? Math.min(1, n / r1.next) : 1);
    const from = up ? 0 : share(g.before);
    return `<li class="clear-gain${up ? ' is-up' : ''}">
        <span class="clear-gain-name">${esc(s?.zh ?? g.id)}</span>
        <span class="clear-gain-bar"><i style="width:${Math.round(from * 100)}%" data-to="${Math.round(share(g.after) * 100)}%"></i></span>
        <span class="clear-gain-rank">${up ? `升到「${esc(r1.zh)}」` : esc(r1.zh)} <small>${g.after}${r1.next ? `/${r1.next}` : ''}</small></span>
      </li>`;
  }

  function countUp(el: HTMLElement, to: number) {
    if (reduced()) return void (el.textContent = `+${to}`);
    const t0 = performance.now();
    const step = (t: number) => {
      const u = Math.min(1, (t - t0) / 900);
      el.textContent = `+${Math.round(to * (1 - (1 - u) ** 3))}`;
      if (u < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** "+24" travels from the ring (or the panel) to the level chip, which then glows. */
  function fly(xp: number) {
    const chip = document.querySelector<HTMLElement>('[data-lv-chip]');
    if (!chip || chip.hidden) return;
    document.documentElement.classList.remove('hdr-hidden');
    const src = (ring && ring.getBoundingClientRect().width ? ring : panel)!.getBoundingClientRect();
    const dst = chip.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'xp-fly';
    el.textContent = `+${xp}`;
    el.style.left = `${src.left + src.width / 2}px`;
    el.style.top = `${src.top + Math.min(src.height / 2, 40)}px`;
    document.body.append(el);
    const dx = dst.left + dst.width / 2 - (src.left + src.width / 2);
    const dy = dst.top + dst.height / 2 - (src.top + Math.min(src.height / 2, 40));
    const anim = el.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.6)', opacity: 0 },
        { transform: 'translate(-50%, -110%) scale(1.15)', opacity: 1, offset: 0.25 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.5)`, opacity: 0.2 },
      ],
      { duration: reduced() ? 1 : 1100, easing: 'cubic-bezier(0.5, 0, 0.3, 1)' },
    );
    anim.onfinish = () => {
      el.remove();
      chip.classList.remove('is-glow');
      void chip.offsetWidth;
      chip.classList.add('is-glow');
    };
  }

  document.addEventListener('rw:credit', (e) => {
    const c = (e as CustomEvent<Credit>).detail;
    if (c.key === o.facts.key) celebrate(c);
  });

  // ---- what to read next: the first unread candidates
  if (nextBox) {
    const fresh = o.next.filter((n) => !hasRead(n.key) && !((getProgress(n.url)?.block ?? 0) > 0)).slice(0, 3);
    if (fresh.length) {
      nextBox.innerHTML = `<h3>下一关</h3><div class="clear-next-list">${fresh
        .map((n) => {
          const r = difficultyRule(n.d as Difficulty);
          return `<a class="clear-next-card" href="${esc(n.url)}"><small>${esc(n.why)}</small><b>${esc(n.title)}</b>
            <span class="diff d-${n.d}" data-d="${n.d}" data-skills="${esc(n.skills.join(' '))}"><span class="diff-stars" aria-hidden="true">${'★'.repeat(n.d)}<i>${'★'.repeat(5 - n.d)}</i></span><span class="diff-label">${r.zh}</span><span class="diff-vs" data-vs hidden></span></span></a>`;
        })
        .join('')}</div>`;
      markChallenges(nextBox);
    }
  }

  paintRing();
  paintPreview('');

  return {
    /** Reading progress: blocks reached and active seconds so far. */
    read(reached: number, active: number) {
      if (done || listening) return;
      if (o.episode) {
        // Episodes count by listening; until play starts, say so instead of showing reading bars.
        detail = '收听 80% 结算';
        paintRing();
        paintPreview(bar('收听 80%', 0, '未开始') + '<p class="clear-hint">按播放键开始收听，听满八成即可结算。</p>');
        return;
      }
      a = Math.min(1, reached / Math.max(1, o.reach));
      b = Math.min(1, active / Math.max(1, o.needed));
      detail = `读到 ${Math.round(a * 90)}% / 90% · 专注阅读 ${fmt(active)} / ${fmt(o.needed)}`;
      paintRing();
      paintPreview(
        bar('读到 90%', a, `${Math.round(a * 90)}%`) +
          bar('专注阅读', b, `${fmt(active)} / ${fmt(o.needed)}`) +
          (a >= 1 && b < 1 ? `<p class="clear-hint">还差 ${fmt(o.needed - active)} 的专注阅读就能结算——回头再看看重点吧。</p>` : ''),
      );
    },
    /** Podcast episodes: minutes played of the duration (80% counts). */
    listen(played: number, duration: number) {
      if (done || !duration || played <= 0) return;
      listening = true;
      a = b = Math.min(1, played / (duration * 0.8));
      detail = `已收听 ${fmt(played)} / ${fmt(duration * 0.8)}`;
      paintRing();
      paintPreview(bar('收听 80%', a, `${fmt(played)} / ${fmt(duration * 0.8)}`));
    },
  };
}
