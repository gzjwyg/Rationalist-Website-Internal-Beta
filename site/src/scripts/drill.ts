// A drill on /train/<id>/ (docs/PROGRESSION.md#drills): one question at a time, graded at once,
// with the explanation and a link to the paragraph that teaches it; a combo for answers in a row;
// at the end the score, how it compares with your first and best attempts, the 90%-interval hit
// rate and stated-probability score, the XP, and how the skill's 实测 moved.

import { escapeHtml as esc, toast } from './store.ts';
import { creditDrill } from './progress.ts';
import { attempts, grade, testedScores } from '../lib/training.ts';
import type { Answer, Attempt } from '../lib/training.ts';
import { skillById } from '../lib/progression.ts';
import type { Drill, DrillQuestion } from '../lib/content/types.ts';

const KIND_LABEL: Record<DrillQuestion['kind'], string> = {
  single: '单选',
  multi: '多选',
  truefalse: '判断',
  probability: '概率估计',
  interval: '90% 区间估计',
  reflect: '反思',
};

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => (Math.abs(x) >= 10000 ? x.toLocaleString('zh-CN') : String(x));

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function saveReflection(drill: string, q: string, text: string, rating: number) {
  try {
    const list = JSON.parse(localStorage.getItem('rw:reflections') ?? '[]');
    list.push({ drill, q, at: new Date().toISOString(), text: text.slice(0, 2000), rating });
    localStorage.setItem('rw:reflections', JSON.stringify(list.slice(-200)));
  } catch {
    /* storage unavailable: the reflection lasts for this page view */
  }
}

export function initDrill(root: HTMLElement, drill: Drill) {
  const stage = root.querySelector<HTMLElement>('[data-stage]')!;
  const dots = root.querySelector<HTMLElement>('[data-dots]')!;
  const comboEl = root.querySelector<HTMLElement>('[data-combo]')!;

  let qs: DrillQuestion[] = [];
  let i = 0;
  let combo = 0;
  let bestCombo = 0;
  let results: { q: DrillQuestion; score: number | null; answer: Answer }[] = [];
  let answered = false;
  let current: () => Answer | null = () => null;

  const past = () => attempts().filter((a) => a.id === drill.id && !a.ungraded);

  // ---- intro
  function intro() {
    const runs = past();
    const best = runs.length ? Math.max(...runs.map((r) => r.score)) : null;
    dots.innerHTML = '';
    comboEl.hidden = true;
    stage.innerHTML = `<div class="dr-intro">
        <p class="dr-kicker">训练 · ${drill.draw} 题 · ${[...new Set(drill.questions.map((q) => KIND_LABEL[q.kind]))].join(' / ')}</p>
        ${drill.summary ? `<p class="dr-summary">${esc(drill.summary)}</p>` : ''}
        ${runs.length ? `<p class="dr-past">你练过 ${runs.length} 次 · 最好成绩 <b>${pct(best!)}</b> · 第一次 ${pct(runs[0].score)}</p>` : '<p class="dr-past">第一次练习：这次的成绩会成为你的起点，之后每次都和它比较。</p>'}
        <button type="button" class="btn primary dr-go" data-start>开始训练</button>
        <p class="dr-keys hover-only">键盘：<kbd>1</kbd>–<kbd>4</kbd> 选择 · <kbd>Enter</kbd> 提交 / 下一题</p>
      </div>`;
    stage.querySelector<HTMLButtonElement>('[data-start]')!.addEventListener('click', start);
  }

  function start() {
    qs = shuffle(drill.questions).slice(0, drill.draw);
    i = 0;
    combo = 0;
    bestCombo = 0;
    results = [];
    dots.innerHTML = qs.map(() => '<i></i>').join('');
    show();
  }

  // ---- one question
  function show() {
    const q = qs[i];
    answered = false;
    dots.querySelectorAll('i').forEach((d, k) => d.classList.toggle('is-now', k === i));
    stage.innerHTML = `<div class="dr-q">
        <p class="dr-kicker">第 ${i + 1} / ${qs.length} 题 · ${KIND_LABEL[q.kind]}</p>
        <h2 class="dr-text" tabindex="-1">${esc(q.q)}</h2>
        <div class="dr-input" data-input></div>
        <div class="dr-feedback" data-feedback hidden></div>
        <div class="dr-actions"><button type="button" class="btn primary" data-submit disabled>提交</button></div>
      </div>`;
    const box = stage.querySelector<HTMLElement>('[data-input]')!;
    const submit = stage.querySelector<HTMLButtonElement>('[data-submit]')!;
    const ready = (ok: boolean) => (submit.disabled = !ok);
    current = mountInput(q, box, ready);
    submit.addEventListener('click', check);
    // Text answers get the caret; choices leave focus on the question, so 1–4 then Enter works
    // without Enter re-pressing whichever option had focus.
    (stage.querySelector<HTMLElement>('.dr-input input:not([type=range]), .dr-input textarea') ?? stage.querySelector<HTMLElement>('.dr-text'))?.focus({ preventScroll: true });
  }

  function mountInput(q: DrillQuestion, box: HTMLElement, ready: (ok: boolean) => void): () => Answer | null {
    if (q.kind === 'single' || q.kind === 'multi' || q.kind === 'truefalse') {
      const opts = q.kind === 'truefalse' ? ['对', '错'] : q.options!;
      box.innerHTML = `<div class="dr-opts${q.kind === 'truefalse' ? ' is-tf' : ''}" role="group">${opts
        .map((o, k) => `<button type="button" class="dr-opt" data-k="${k}" aria-pressed="false"><kbd>${k + 1}</kbd><span>${esc(o)}</span></button>`)
        .join('')}</div>${q.kind === 'multi' ? '<p class="dr-hint">可以选多项</p>' : ''}`;
      const buttons = [...box.querySelectorAll<HTMLButtonElement>('.dr-opt')];
      buttons.forEach((b) =>
        b.addEventListener('click', () => {
          if (answered) return;
          if (q.kind !== 'multi') buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          else b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
          ready(buttons.some((x) => x.getAttribute('aria-pressed') === 'true'));
        }),
      );
      return () => {
        const picked = buttons.filter((x) => x.getAttribute('aria-pressed') === 'true').map((x) => Number(x.dataset.k));
        if (!picked.length) return null;
        if (q.kind === 'multi') return picked;
        if (q.kind === 'truefalse') return picked[0] === 0;
        return picked[0];
      };
    }
    if (q.kind === 'probability') {
      box.innerHTML = `<div class="dr-prob">
          <p class="dr-hint">这句话为真的概率是多少？</p>
          <output class="dr-prob-v" data-v>50%</output>
          <input type="range" min="1" max="99" value="50" step="1" aria-label="为真的概率" data-range />
          <div class="dr-prob-scale" aria-hidden="true"><span>肯定为假</span><span>五五开</span><span>肯定为真</span></div>
          <div class="dr-prob-quick">${[10, 30, 50, 70, 90].map((v) => `<button type="button" data-p="${v}">${v}%</button>`).join('')}</div>
        </div>`;
      const range = box.querySelector<HTMLInputElement>('[data-range]')!;
      const out = box.querySelector<HTMLElement>('[data-v]')!;
      const set = (v: number) => {
        range.value = String(v);
        out.textContent = `${v}%`;
        ready(true);
      };
      range.addEventListener('input', () => set(Number(range.value)));
      box.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => b.addEventListener('click', () => set(Number(b.dataset.p))));
      ready(true);
      return () => Number(range.value) / 100;
    }
    if (q.kind === 'interval') {
      box.innerHTML = `<div class="dr-int">
          <p class="dr-hint">给一个区间，你有 <b>90%</b> 的把握真值落在里面。太宽没意义，太窄会落空。</p>
          <div class="dr-int-row"><label>下限<input class="input" type="number" inputmode="decimal" data-lo /></label><span>—</span><label>上限<input class="input" type="number" inputmode="decimal" data-hi /></label>${q.unit ? `<span class="dr-unit">${esc(q.unit)}</span>` : ''}</div>
          <p class="dr-hint dr-warn" data-int-warn hidden>下限比上限大了，对调一下？</p>
        </div>`;
      const lo = box.querySelector<HTMLInputElement>('[data-lo]')!;
      const warn = box.querySelector<HTMLElement>('[data-int-warn]')!;
      const hi = box.querySelector<HTMLInputElement>('[data-hi]')!;
      const val = () => [lo.valueAsNumber, hi.valueAsNumber] as [number, number];
      const upd = () => {
        const [a, b] = val();
        warn.hidden = !(Number.isFinite(a) && Number.isFinite(b) && a > b);
        ready(Number.isFinite(a) && Number.isFinite(b) && a <= b);
      };
      lo.addEventListener('input', upd);
      hi.addEventListener('input', upd);
      return () => {
        const [a, b] = val();
        return Number.isFinite(a) && Number.isFinite(b) && a <= b ? [a, b] : null;
      };
    }
    // reflect
    box.innerHTML = `<div class="dr-ref">
        <textarea class="input" rows="4" maxlength="2000" placeholder="写下你的回答（只保存在这个浏览器里）" data-text></textarea>
        ${q.rubric?.length ? `<p class="dr-hint">好的回答通常会：</p><ul class="dr-rubric">${q.rubric.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
        <p class="dr-hint">对照上面，你做到了几成？</p>
        <div class="dr-rate" role="group">${[1, 2, 3, 4, 5].map((v) => `<button type="button" data-r="${v}" aria-pressed="false">${'●'.repeat(v)}${'○'.repeat(5 - v)}</button>`).join('')}</div>
      </div>`;
    const text = box.querySelector<HTMLTextAreaElement>('[data-text]')!;
    let rating = 0;
    box.querySelectorAll<HTMLButtonElement>('[data-r]').forEach((b) =>
      b.addEventListener('click', () => {
        rating = Number(b.dataset.r);
        box.querySelectorAll('[data-r]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        ready(true);
      }),
    );
    return () => (rating ? { text: text.value, rating } : null);
  }

  function check() {
    if (answered) return next();
    const q = qs[i];
    const a = current();
    if (a === null) return;
    answered = true;
    const score = grade(q, a);
    results.push({ q, score, answer: a });
    if (q.kind === 'reflect') {
      const r = a as { text: string; rating: number };
      saveReflection(drill.id, q.id, r.text, r.rating);
    }
    const good = score === null ? null : score >= 0.75;
    if (good === true) {
      combo += 1;
      bestCombo = Math.max(bestCombo, combo);
    } else if (good === false) combo = 0;
    paintCombo();
    const dot = dots.querySelectorAll('i')[i];
    dot.classList.add(good === null ? 'is-neutral' : good ? 'is-ok' : 'is-no');

    // Mark the options.
    stage.querySelectorAll<HTMLButtonElement>('.dr-opt').forEach((b) => {
      b.disabled = true;
      const k = Number(b.dataset.k);
      const right = q.kind === 'truefalse' ? (k === 0) === q.answer : q.kind === 'multi' ? (q.answer as number[]).includes(k) : k === q.answer;
      if (right) b.classList.add('is-right');
      else if (b.getAttribute('aria-pressed') === 'true') b.classList.add('is-wrong');
    });
    stage.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement>('[data-input] input, [data-input] button, [data-input] textarea').forEach((x) => (x.disabled = true));

    const fb = stage.querySelector<HTMLElement>('[data-feedback]')!;
    fb.hidden = false;
    fb.className = `dr-feedback ${good === null ? 'is-neutral' : good ? 'is-ok' : 'is-no'}`;
    fb.innerHTML = `<p class="dr-verdict">${verdict(q, a, score)}</p>${detail(q, a)}${q.explain ? `<p class="dr-explain">${esc(q.explain)}</p>` : ''}${q.ref ? `<a class="dr-ref-link" href="${esc(q.ref.url)}" target="_blank" rel="noopener">在《${esc(q.ref.title)}》里看这一段 ↗</a>` : ''}`;
    const btn = stage.querySelector<HTMLButtonElement>('[data-submit]')!;
    btn.disabled = false;
    btn.textContent = i + 1 < qs.length ? '下一题' : '看结果';
    btn.focus({ preventScroll: true });
    if (!reduced()) stage.querySelector('.dr-q')!.classList.add(good === false ? 'shake' : 'pop');
    if (good) navigator.vibrate?.(12);
  }

  function verdict(q: DrillQuestion, a: Answer, score: number | null): string {
    if (score === null) return '已记录 · 反思题不计分';
    if (q.kind === 'probability') {
      const p = a as number;
      return `答案：${q.answer ? '为真' : '为假'} · 你给了 ${pct(p)} · 得分 ${pct(score)}${score >= 0.9 ? ' · 判断又准又有把握' : score >= 0.75 ? ' · 方向对了' : ' · 有把握地错了，代价最大'}`;
    }
    if (q.kind === 'interval') return score ? '✓ 区间命中' : '✗ 真值落在区间之外';
    if (q.kind === 'multi' && score > 0 && score < 1) return `部分正确 · ${pct(score)}`;
    return score ? '✓ 正确' : '✗ 不对';
  }

  /** Interval questions: a number line with your range and the true value. */
  function detail(q: DrillQuestion, a: Answer): string {
    if (q.kind !== 'interval') return '';
    const [lo, hi] = a as [number, number];
    const t = q.answer as number;
    const min = Math.min(lo, t);
    const max = Math.max(hi, t);
    const pad = (max - min) * 0.12 || Math.abs(t) * 0.1 || 1;
    const x = (v: number) => `${(((v - (min - pad)) / (max - min + 2 * pad)) * 100).toFixed(2)}%`;
    const unit = q.unit ? ` ${esc(q.unit)}` : '';
    return `<div class="dr-line" aria-label="你的区间 ${num(lo)}–${num(hi)}，真值 ${num(t)}">
        <span class="dr-band" style="left:${x(lo)};width:calc(${x(hi)} - ${x(lo)})"></span>
        <span class="dr-truth" style="left:${x(t)}"><b>${num(t)}${unit}</b></span>
        <span class="dr-end" style="left:${x(lo)}">${num(lo)}</span><span class="dr-end" style="left:${x(hi)}">${num(hi)}</span>
      </div>`;
  }

  function paintCombo() {
    comboEl.hidden = combo < 2;
    if (combo < 2) return;
    comboEl.textContent = `连对 ×${combo}`;
    if (reduced()) return;
    comboEl.classList.remove('bump');
    void comboEl.offsetWidth;
    comboEl.classList.add('bump');
  }

  function next() {
    i += 1;
    if (i < qs.length) show();
    else finish();
  }

  // ---- results
  function finish() {
    const graded = results.filter((r) => r.score !== null);
    // Only reflections drawn: the practice counts, but nothing was measured.
    const ungraded = !graded.length;
    const score = ungraded ? 0 : graded.reduce((s, r) => s + r.score!, 0) / graded.length;
    const runs = past();
    const best = runs.length ? Math.max(...runs.map((r) => r.score)) : null;
    const first = runs[0]?.score ?? null;
    const probs = results.filter((r) => r.q.kind === 'probability').map((r) => [r.answer as number, !!r.q.answer] as [number, boolean]);
    const ints = results.filter((r) => r.q.kind === 'interval');
    const hits = ints.filter((r) => r.score === 1).length;
    const before = testedScores();
    const attempt: Attempt = {
      id: drill.id,
      at: new Date().toISOString(),
      score,
      skills: ungraded ? [] : drill.skills,
      probs: probs.length ? probs : undefined,
      hits: ints.length ? [hits, ints.length] : undefined,
      ungraded: ungraded || undefined,
    };
    const xp = creditDrill(attempt, drill.title);
    const after = testedScores();
    comboEl.hidden = true;
    dots.querySelectorAll('i').forEach((d) => d.classList.remove('is-now'));

    const hitRate = ints.length ? hits / ints.length : null;
    const hitNote =
      hitRate === null
        ? ''
        : `<li><span>90% 区间命中</span><b>${hits}/${ints.length}</b><small>${hitRate >= 0.8 ? (hitRate === 1 && ints.length >= 5 ? '可能太保守了，区间可以收窄' : '接近 90%，校准良好') : '低于 90%：区间偏窄，过度自信'}</small></li>`;
    const delta = (v: number | null, label: string) =>
      v === null ? '' : `<li><span>${label}</span><b class="${score > v ? 'up' : score < v ? 'down' : ''}">${score > v ? '▲' : score < v ? '▼' : '='} ${Math.abs(Math.round((score - v) * 100))}</b><small>${pct(v)} → ${pct(score)}</small></li>`;
    const skillRows = drill.skills
      .map((id) => {
        const s = skillById.get(id);
        const b = before.get(id)?.latest;
        const a = after.get(id)?.latest;
        if (!s || a === undefined) return '';
        return `<li><span>「${esc(s.zh)}」实测</span><b>${pct(a)}</b><small>${b === undefined ? '第一次有了实测' : `${pct(b)} → ${pct(a)}`}</small></li>`;
      })
      .join('');
    if (ungraded) {
      stage.innerHTML = `<div class="dr-done">
          <div class="dr-sum">
            <p class="dr-kicker">练习完成</p>
            <p class="dr-xp">${xp ? `+${xp} 经验` : '今天训练的经验已经拿满了'}</p>
            <p class="dr-summary">你的反思已经保存在这个浏览器里。反思题不计分，也不计入实测。</p>
            <div class="dr-again"><button type="button" class="btn primary" data-again>再练一次</button><a class="btn" href="/train/">回训练场</a></div>
          </div>
        </div>`;
      stage.querySelector('[data-again]')!.addEventListener('click', start);
      return;
    }
    stage.innerHTML = `<div class="dr-done">
        <div class="dr-score" style="--s:${score}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="tr"></circle><circle cx="60" cy="60" r="52" class="arc" pathLength="1"></circle></svg><b data-score>0%</b><span>得分</span></div>
        <div class="dr-sum">
          <p class="dr-kicker">训练完成${best !== null && score > best ? ' · <em>新纪录</em>' : ''}</p>
          <p class="dr-xp">${xp ? `+${xp} 经验` : '今天训练的经验已经拿满了，成绩照样记录'}</p>
          <ul class="dr-stats">
            ${delta(first, '比第一次')}
            ${delta(best, '比最好成绩')}
            ${hitNote}
            ${probs.length ? `<li><span>概率判断得分</span><b>${pct(probs.reduce((s, [p, y]) => s + 1 - (p - (y ? 1 : 0)) ** 2, 0) / probs.length)}</b><small>1 − Brier，五五开是 75%</small></li>` : ''}
            ${bestCombo >= 2 ? `<li><span>最高连对</span><b>×${bestCombo}</b></li>` : ''}
            ${skillRows}
          </ul>
          <div class="dr-again"><button type="button" class="btn primary" data-again>再练一次</button><a class="btn" href="/train/">回训练场</a><a class="btn" href="/me/">看我的能力</a></div>
        </div>
      </div>`;
    stage.querySelector('[data-again]')!.addEventListener('click', start);
    const out = stage.querySelector<HTMLElement>('[data-score]')!;
    const ring = stage.querySelector<HTMLElement>('.dr-score')!;
    if (reduced()) out.textContent = pct(score);
    else {
      ring.classList.add('is-anim');
      const t0 = performance.now();
      const step = (t: number) => {
        const u = Math.min(1, (t - t0) / 1000);
        out.textContent = pct(score * (1 - (1 - u) ** 3));
        if (u < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    if (best !== null && score > best) toast('新纪录！');
  }

  // ---- keyboard
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement;
    const typing = t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range');
    if (e.key === 'Enter' && !(t.tagName === 'TEXTAREA' && !e.metaKey)) {
      const b = stage.querySelector<HTMLButtonElement>('[data-submit]:not(:disabled), [data-start]');
      // On a chosen option, Enter submits (it would otherwise toggle the option again).
      if (b && (t.tagName !== 'BUTTON' || t.closest('.dr-opt')) && !t.closest('a')) {
        e.preventDefault();
        b.click();
      }
      return;
    }
    if (typing || answered) return;
    const k = Number(e.key);
    if (k >= 1 && k <= 9) stage.querySelector<HTMLButtonElement>(`.dr-opt[data-k="${k - 1}"]`)?.click();
  });

  intro();
}
