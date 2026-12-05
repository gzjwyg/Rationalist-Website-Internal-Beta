// ?stats=1 overlay: FPS, p95 frame time, tier and draw calls.

import type { Tier } from '../types.ts';

export function createStats() {
  const el = document.createElement('pre');
  el.className = 'ar-stats';
  document.body.append(el);
  const gaps: number[] = [];
  let last = 0;
  let shown = 0;
  let tier = '';
  return {
    tier(t: Tier | null) {
      tier = t ?? 'static';
    },
    frame(_renderMs: number, calls: number) {
      const now = performance.now();
      if (last) gaps.push(now - last);
      last = now;
      if (gaps.length > 120) gaps.shift();
      if (now - shown < 500 || !gaps.length) return;
      shown = now;
      const sorted = [...gaps].sort((a, b) => a - b);
      const avg = gaps.reduce((s, x) => s + x, 0) / gaps.length;
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
      el.textContent = `FPS  ${(1000 / avg).toFixed(0).padStart(4)}\nP95  ${p95.toFixed(1).padStart(4)} ms\nTIER ${tier.toUpperCase().padStart(6)}\nDRAW ${String(calls).padStart(4)}`;
    },
  };
}
