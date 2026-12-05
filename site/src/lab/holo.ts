// Holographic UI helpers: text decode, number rollers, iridescent tilting glass panels,
// the ?stats=1 overlay and the HUD's camera-driven rulers.

const LATIN = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&$@/<>';
const CJK = '理性文库地图疆域贝叶斯校准先验后验证据概率模型推断信念更新似然偏误对齐';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pickGlyph = (ch: string) => {
  const src = /[　-鿿]/.test(ch) ? CJK : LATIN;
  return src[(Math.random() * src.length) | 0];
};

const decoding = new WeakMap<HTMLElement, number>();

/** Random CJK and latin glyphs resolve left-to-right into the real text. */
export function decode(el: HTMLElement, final: string, frozen = false, ms = 700): Promise<void> {
  if (frozen || reduced()) {
    el.textContent = final;
    return Promise.resolve();
  }
  const token = (decoding.get(el) ?? 0) + 1;
  decoding.set(el, token);
  const chars = [...final];
  const t0 = performance.now();
  return new Promise((resolve) => {
    const stepFn = (now: number) => {
      if (decoding.get(el) !== token) return resolve();
      const u = Math.min(1, (now - t0) / ms);
      const front = u * chars.length;
      el.textContent = chars.map((ch, i) => (ch === ' ' || i < front ? ch : pickGlyph(ch))).join('');
      if (u < 1) requestAnimationFrame(stepFn);
      else {
        el.textContent = final;
        resolve();
      }
    };
    requestAnimationFrame(stepFn);
  });
}

const rollingNum = new WeakMap<HTMLElement, number>();

/** Rolls a numeric readout from its current value to `to`, formatted by `fmt`. */
export function rollNumber(el: HTMLElement, to: number, fmt: (v: number) => string, frozen = false, ms = 900) {
  const from = Number(el.dataset.v ?? 0);
  el.dataset.v = String(to);
  if (frozen || reduced()) {
    el.textContent = fmt(to);
    return;
  }
  const token = (rollingNum.get(el) ?? 0) + 1;
  rollingNum.set(el, token);
  const t0 = performance.now();
  const stepFn = (now: number) => {
    if (rollingNum.get(el) !== token) return;
    const u = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - u, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (u < 1) requestAnimationFrame(stepFn);
  };
  requestAnimationFrame(stepFn);
}

/**
 * Iridescent conic borders follow the cursor angle; panels tilt toward the cursor (≤ 6°).
 * Panels opt in with the class `holo`; the edge and sheen are added here.
 */
export function initHolo(frozen: boolean) {
  const panels = () => document.querySelectorAll<HTMLElement>('.holo:not([hidden])');
  for (const el of document.querySelectorAll<HTMLElement>('.holo')) {
    if (el.querySelector(':scope > .holo-edge')) continue;
    const edge = document.createElement('i');
    edge.className = 'holo-edge';
    const sheen = document.createElement('i');
    sheen.className = 'holo-sheen';
    el.prepend(edge, sheen);
  }
  if (frozen) {
    document.body.style.setProperty('--holo-ang', '210deg');
    return;
  }
  let px = innerWidth / 2, py = innerHeight / 2, queued = false;
  const paint = () => {
    queued = false;
    const ang = (Math.atan2(py - innerHeight / 2, px - innerWidth / 2) * 180) / Math.PI + 90;
    document.body.style.setProperty('--holo-ang', `${ang.toFixed(1)}deg`);
    if (reduced()) return;
    for (const el of panels()) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const dx = Math.max(-1, Math.min(1, (px - (r.left + r.width / 2)) / (innerWidth / 2)));
      const dy = Math.max(-1, Math.min(1, (py - (r.top + r.height / 2)) / (innerHeight / 2)));
      el.style.setProperty('--ry', `${(dx * 6).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${(-dy * 6).toFixed(2)}deg`);
    }
  };
  addEventListener(
    'pointermove',
    (e) => {
      px = e.clientX;
      py = e.clientY;
      if (!queued) {
        queued = true;
        requestAnimationFrame(paint);
      }
    },
    { passive: true },
  );
  paint();
}

/** ?stats=1: FPS (1 s average), frame-time p95, tier, particle count and draw calls. */
export function createStats() {
  const el = document.createElement('pre');
  el.className = 'lab-stats';
  document.body.append(el);
  const stamps: number[] = [];
  const gaps: number[] = [];
  let lastShown = 0;
  let prev = 0;
  return {
    frame(now: number, calls: number, tier: string, particles: number) {
      if (prev) {
        gaps.push(now - prev);
        if (gaps.length > 240) gaps.shift();
      }
      prev = now;
      stamps.push(now);
      while (stamps.length && stamps[0] < now - 1000) stamps.shift();
      if (now - lastShown < 250) return;
      lastShown = now;
      const sorted = [...gaps].sort((a, b) => a - b);
      const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
      el.textContent =
        `FPS   ${stamps.length.toString().padStart(4)}  (1s)\n` +
        `P95   ${p95.toFixed(1).padStart(6)} ms\n` +
        `TIER  ${tier.toUpperCase().padStart(6)}\n` +
        `PTS   ${particles.toLocaleString('en').padStart(8)}\n` +
        `CALLS ${calls.toString().padStart(6)}`;
    },
  };
}
