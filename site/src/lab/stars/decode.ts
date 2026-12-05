// A line that resolves out of noise, character by character, left to right.

const GLYPHS = '星辰光年天穹黎明引力轨道观测假设证据01∴∵≈∞·+×/<>#ΔΣΩλψ';

export function decode(el: HTMLElement, text: string, ms: number, instant = false): Promise<void> {
  const chars = [...text];
  if (instant) {
    el.textContent = text;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const start = performance.now();
    const step = () => {
      const u = Math.min(1, (performance.now() - start) / ms);
      const done = Math.floor(u * chars.length * 1.15 - 0.15 * chars.length);
      el.textContent = chars
        .map((c, i) => (i < done || c === ' ' ? c : i < done + 6 ? GLYPHS[(Math.random() * GLYPHS.length) | 0] : '　'))
        .join('');
      if (u < 1) requestAnimationFrame(step);
      else {
        el.textContent = text;
        resolve();
      }
    };
    step();
  });
}
