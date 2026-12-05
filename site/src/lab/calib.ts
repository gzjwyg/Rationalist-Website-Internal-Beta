// Step 2: one true/false question, a radial confidence dial, then a live belief update.
// Teaches calibration; records nothing remote.

import { glass, tick } from './audio.ts';
import { decode, rollNumber } from './holo.ts';
import { save } from './store.ts';

const $ = (id: string) => document.getElementById(id)!;

import { QUESTIONS, calibrationHistory, answerDay, recordCalibration } from '../lib/calibration.ts';

function pickQuestion(frozen: boolean) {
  if (frozen) return QUESTIONS[0];
  const done = new Set(calibrationHistory().map((e) => e.q));
  const open = QUESTIONS.filter((q) => !done.has(q.id));
  const pool = open.length ? open : QUESTIONS;
  return open.length ? pool[0] : pool[Math.floor(Math.random() * pool.length)];
}
const STOPS = [55, 70, 85, 99];
const PRIOR_STRENGTH = 10;

export type Reaction = 'good' | 'wrong' | 'meh';

function feedback(correct: boolean, conf: number): string {
  if (correct && conf === 99) return '答对了，99% 也兑现了——但记住，99% 意味着一百次里你只允许自己错一次。';
  if (correct && conf >= 85) return '高置信且答对——把握与事实相称，这就是校准良好的样子。';
  if (correct) return '低置信但答对——你可以更相信自己一点。';
  if (conf >= 85) return '高置信却答错——这正是校准要练的：感觉确定，不等于真的确定。';
  return '答错了，但你没有押上全部把握——留有余地，让错误的代价更小。';
}

export function reactionFor(correct: boolean, conf: number): Reaction {
  const brier = (1 - (correct ? conf : 100 - conf) / 100) ** 2;
  if (brier < 0.1) return 'good';
  if (!correct && conf >= 85) return 'wrong';
  return 'meh';
}

// ---- Dial geometry: a 270° arc from 50% (bottom-left) clockwise to 100% (bottom-right). -------
const R = 78;
const A0 = 135;
const angleOf = (v: number) => A0 + ((v - 50) / 50) * 270;
const pt = (deg: number, r = R) => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r];
function arc(v0: number, v1: number, r = R) {
  const [x0, y0] = pt(angleOf(v0), r), [x1, y1] = pt(angleOf(v1), r);
  const large = angleOf(v1) - angleOf(v0) > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
const nearest = (v: number) => STOPS.reduce((b, s) => (Math.abs(s - v) < Math.abs(b - v) ? s : b), STOPS[0]);

function buildDial(svg: SVGSVGElement) {
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag: string, attrs: Record<string, string | number>) => {
    const e = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    svg.append(e);
    return e;
  };
  el('path', { d: arc(50, 100), class: 'd-track' });
  el('path', { d: arc(50, 100, R - 9), class: 'd-inner' });
  for (let v = 50; v <= 100; v += 2.5) {
    const [x0, y0] = pt(angleOf(v), R + 4), [x1, y1] = pt(angleOf(v), R + (v % 10 === 0 ? 11 : 7));
    el('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: 'd-tick' });
  }
  const fill = el('path', { d: arc(50, 50.01), class: 'd-fill' });
  const needle = el('line', { x1: 0, y1: 0, x2: 0, y2: 0, class: 'd-needle' });
  // The grip: a knob riding the arc, so the dial reads as something to turn.
  const knob = el('circle', { cx: 0, cy: 0, r: 9, class: 'd-knob' });
  const stops = STOPS.map((s) => {
    const [x, y] = pt(angleOf(s), R + 22);
    const [cx, cy] = pt(angleOf(s));
    el('circle', { cx, cy, r: 5, class: 'd-stop', 'data-v': s });
    const label = el('text', { x, y: y + 3.5, class: 'd-label', 'data-v': s });
    label.textContent = String(s);
    return label;
  });
  return {
    set(v: number) {
      fill.setAttribute('d', arc(50, Math.max(50.01, v)));
      // A short needle just inside the arc, clear of the readout in the middle.
      const [x0, y0] = pt(angleOf(v), R - 24), [x, y] = pt(angleOf(v), R - 8);
      needle.setAttribute('x1', x0.toFixed(2));
      needle.setAttribute('y1', y0.toFixed(2));
      needle.setAttribute('x2', x.toFixed(2));
      needle.setAttribute('y2', y.toFixed(2));
      const [kx, ky] = pt(angleOf(v));
      knob.setAttribute('cx', kx.toFixed(2));
      knob.setAttribute('cy', ky.toFixed(2));
      stops.forEach((s) => s.classList.toggle('is-on', Number(s.dataset.v) === v));
      svg.querySelectorAll('.d-stop').forEach((c) => c.classList.toggle('is-on', Number((c as SVGElement).dataset.v) <= v));
    },
  };
}

// ---- Belief curve: Beta prior (centred on the stated confidence) → posterior. ----------------
function betaCurve(a: number, b: number, n = 120): number[] {
  const ys: number[] = [];
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    const x = Math.min(0.999, Math.max(0.001, i / n));
    const y = Math.exp((a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x));
    ys.push(y);
    sum += y / n;
  }
  return ys.map((y) => y / sum);
}
function curvePath(ys: number[], scale: number, close: boolean) {
  const W = 300, H = 120, n = ys.length - 1;
  let d = ys.map((y, i) => `${i ? 'L' : 'M'}${((i / n) * W).toFixed(1)} ${(H - 6 - (y / scale) * (H - 18)).toFixed(1)}`).join('');
  if (close) d += `L${W} ${H - 6}L0 ${H - 6}Z`;
  return d;
}

function animateBelief(conf: number, correct: boolean, frozen: boolean) {
  const c = conf / 100;
  // Prior Beta(a0, b0) with its mode at the stated confidence: (a0 - 1) / (a0 + b0 - 2) = c.
  const a0 = 1 + c * PRIOR_STRENGTH, b0 = 1 + (1 - c) * PRIOR_STRENGTH;
  const a1 = a0 + (correct ? 1 : 0), b1 = b0 + (correct ? 0 : 1);
  const prior = betaCurve(a0, b0);
  const post = betaCurve(a1, b1);
  const scale = Math.max(...prior.slice(2, -2), ...post.slice(2, -2)) * 1.08;
  $('belief-prior').setAttribute('d', curvePath(prior, scale, false));
  const marker = $('belief-mark');
  marker.setAttribute('x1', String(c * 300));
  marker.setAttribute('x2', String(c * 300));
  const area = $('belief-post');
  const line = $('belief-line');
  const draw = (u: number) => {
    const ys = betaCurve(a0 + (a1 - a0) * u, b0 + (b1 - b0) * u);
    area.setAttribute('d', curvePath(ys, scale, true));
    line.setAttribute('d', curvePath(ys, scale, false));
  };
  const meanPrior = a0 / (a0 + b0), meanPost = a1 / (a1 + b1);
  const brier = (1 - (correct ? c : 1 - c)) ** 2;
  const mean = $('ro-mean');
  mean.dataset.v = String(meanPrior);
  rollNumber($('ro-conf'), conf, (v) => `${Math.round(v)}%`, frozen, 900);
  rollNumber($('ro-brier'), brier, (v) => v.toFixed(3), frozen, 1400);
  rollNumber(mean, meanPost, (v) => v.toFixed(3), frozen, 1600);
  void decode($('ro-out'), correct ? '1 · 命中 HIT' : '0 · 落空 MISS', frozen, 600);
  if (frozen) return draw(1);
  draw(0);
  const t0 = performance.now() + 350;
  const stepFn = (now: number) => {
    const u = Math.min(1, Math.max(0, (now - t0) / 1600));
    draw(u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
    if (u < 1) requestAnimationFrame(stepFn);
  };
  requestAnimationFrame(stepFn);
}

/** Resolves when the visitor continues. `preset` fills in an answer for screenshots. */
export function runCalibration(
  code: string,
  frozen: boolean,
  onReact: (r: Reaction) => void,
  preset?: { answer: boolean; conf: number },
): Promise<void> {
  const root = $('lab-calib');
  root.hidden = false;
  const q = pickQuestion(frozen);
  const qEl = root.querySelector<HTMLElement>('.lab-q');
  if (qEl) qEl.textContent = `「${q.text}」`;
  // Progress through the bank: answered questions lit, the current one bright.
  const n = QUESTIONS.indexOf(q) + 1;
  const answered = new Set(frozen ? [] : calibrationHistory().map((e) => e.q));
  $('calib-n').textContent = `第 ${n} / ${QUESTIONS.length} 题`;
  $('calib-segs').innerHTML = QUESTIONS.map((x) => `<i class="${x === q ? 'is-now' : answered.has(x.id) ? 'is-done' : ''}"></i>`).join('');
  const svg = root.querySelector<SVGSVGElement>('#lab-dial svg')!;
  const dialEl = $('lab-dial');
  const dial = buildDial(svg);
  const readout = $('dial-val');
  let answer: boolean | null = null;
  let conf: number | null = null;
  let shown = 70;
  const submit = $('lab-submit') as HTMLButtonElement;
  const why = $('lab-submit-why');
  let done = false;
  dial.set(shown);
  readout.textContent = String(shown);

  return new Promise((resolve) => {
    const setDial = (v: number) => {
      if (done || v === shown) return;
      shown = v;
      dial.set(v);
      readout.textContent = String(v);
      dialEl.setAttribute('aria-valuenow', String(v));
      if (answer !== null) why.textContent = `${answer ? '真' : '假'} · ${v}% 把握`;
      tick(0.8 + (v - 50) / 60);
    };
    const reveal = () => {
      if (answer === null || conf === null || done) return;
      done = true;
      const correct = answer === q.answer;
      root.classList.add('is-revealed', correct ? 'is-right' : 'is-wrong');
      root.querySelectorAll('button[data-answer]').forEach((b) => ((b as HTMLButtonElement).disabled = true));
      dialEl.setAttribute('aria-disabled', 'true');
      submit.disabled = true;
      $('lab-verdict').innerHTML = `<b>答案：${q.answer ? '真 / TRUE' : '假 / FALSE'}</b> 你的判断：${answer ? '真' : '假'} · ${conf}% · ${correct ? '✓' : '✗'}`;
      $('lab-feedback').textContent = `${feedback(correct, conf)}（${q.note}）`;
      $('lab-result').hidden = false;
      void decode($('lab-code'), code, frozen, 900);
      animateBelief(conf, correct, frozen);
      save('calibration', JSON.stringify({ answer, conf, correct }));
      if (!frozen) {
        recordCalibration({ q: q.id, conf, correct, t: answerDay() });
      }
      onReact(reactionFor(correct, conf));
      glass();
      if (!frozen) ($('lab-calib-next') as HTMLButtonElement).focus({ preventScroll: true });
    };
    // Nothing is revealed until the visitor presses 提交判断: answer first, then the dial.
    const commit = () => {
      if (answer === null) return;
      conf = shown;
      dialEl.classList.add('is-set');
      reveal();
    };
    submit.addEventListener('click', commit);

    root.querySelectorAll<HTMLButtonElement>('button[data-answer]').forEach((b) =>
      b.addEventListener('click', () => {
        answer = b.dataset.answer === 'true';
        root.querySelectorAll('button[data-answer]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        tick();
        submit.disabled = false;
        submit.removeAttribute('title');
        why.textContent = `${answer ? '真' : '假'} · ${shown}% 把握`;
      }),
    );

    // Dial: drag around the arc or tap a stop; snaps to 55 / 70 / 85 / 99.
    const fromPointer = (e: PointerEvent) => {
      const r = svg.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      let a = ((Math.atan2(dy, dx) * 180) / Math.PI - A0 + 720) % 360;
      if (a > 270) a = a > 315 ? 0 : 270;
      setDial(nearest(50 + (a / 270) * 50));
    };
    let dragging = false;
    dialEl.addEventListener('pointerdown', (e) => {
      if (done) return;
      dragging = true;
      dialEl.classList.add('is-dragging');
      dialEl.setPointerCapture(e.pointerId);
      const v = (e.target as Element).getAttribute('data-v');
      if (v) setDial(Number(v));
      else fromPointer(e);
    });
    dialEl.addEventListener('pointermove', (e) => dragging && fromPointer(e));
    dialEl.addEventListener('pointerup', () => {
      dragging = false;
      dialEl.classList.remove('is-dragging');
    });
    dialEl.addEventListener('keydown', (e) => {
      if (done) return;
      const i = STOPS.indexOf(shown);
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setDial(STOPS[Math.min(STOPS.length - 1, i + 1)]);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setDial(STOPS[Math.max(0, i - 1)]);
      else if (e.key === 'Enter' || e.key === ' ') commit();
      else return;
      e.preventDefault();
    });

    $('lab-calib-next').addEventListener('click', () => resolve(), { once: true });
    if (preset) {
      root.querySelector<HTMLButtonElement>(`button[data-answer="${preset.answer}"]`)!.click();
      setDial(preset.conf);
      commit();
    }
  });
}
