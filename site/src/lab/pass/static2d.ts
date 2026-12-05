// Fallback for reduced motion, no WebGL2 or ?static=1: a CSS 3D card with a conic-gradient foil.
// Same faces (as images), same flip; tilt follows the pointer unless reduced motion is on.

import type { Face } from './textures.ts';

export interface StaticCard {
  setFaces(front: Face, back: Face): void;
  flip(): void;
  side(): 'front' | 'back';
  setBack(b: boolean): void;
}

export function createStatic(root: HTMLElement, opts: { still: boolean }): StaticCard {
  root.innerHTML = `
    <div class="pf-stage">
      <div class="pf-card" role="button" tabindex="0" aria-label="翻转通行证">
        <div class="pf-face pf-front"><img alt="" /><i class="pf-foil"></i><i class="pf-glare"></i></div>
        <div class="pf-face pf-back"><img alt="" /><i class="pf-foil"></i><i class="pf-glare"></i></div>
      </div>
    </div>`;
  const card = root.querySelector<HTMLElement>('.pf-card')!;
  const [imgF, imgB] = [...root.querySelectorAll('img')];
  let back = false;
  const apply = () => card.classList.toggle('is-back', back);
  card.addEventListener('click', () => api.flip());
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      api.flip();
    }
  });
  if (!opts.still) {
    root.addEventListener('pointermove', (e) => {
      const r = root.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      card.style.setProperty('--rx', `${(-y * 18).toFixed(2)}deg`);
      card.style.setProperty('--ry', `${(x * 24).toFixed(2)}deg`);
      card.style.setProperty('--mx', `${((x + 0.5) * 100).toFixed(1)}%`);
      card.style.setProperty('--my', `${((y + 0.5) * 100).toFixed(1)}%`);
      card.style.setProperty('--fa', `${(x * 160 + y * 90).toFixed(1)}deg`);
    });
  }
  const api: StaticCard = {
    setFaces(front, backFace) {
      imgF.src = front.ink.toDataURL();
      imgB.src = backFace.ink.toDataURL();
    },
    flip() {
      back = !back;
      apply();
    },
    side: () => (back ? 'back' : 'front'),
    setBack(b) {
      back = b;
      apply();
    },
  };
  return api;
}
