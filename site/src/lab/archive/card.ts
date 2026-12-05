// The holographic card that resolves behind the decryption wipe. DOM only; the 3D view drives it
// with show(item) and wipe(u, rect). On phones it is a bottom sheet under the slab.

import type { ArchiveItem } from './data.ts';
import { KIND_LABEL, STATUS_LABEL } from './data.ts';
import type { CardRect } from './shared.ts';

const $ = (id: string) => document.getElementById(id)!;
const GLYPHS = '0123456789ABCDEF#%&@░▒▓▚▞/<>';

/** Deterministic scramble: chars before p·len are final, the next few are glyphs, the rest hidden. */
export function decodeText(text: string, p: number, seed: number): string {
  const chars = [...text];
  const fixed = Math.floor(chars.length * p);
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    if (i < fixed || chars[i] === ' ') out += chars[i];
    else if (i < fixed + 10) out += GLYPHS[(i * 7 + seed * 13 + ((i * seed) >> 2)) % GLYPHS.length];
    else break;
  }
  return out;
}

/** The polygon of the rect left of the diagonal x/w + y/h = c (c in 0..2). */
function diagonal(c: number): string {
  if (c <= 0) return 'polygon(0 0,0 0,0 0)';
  if (c >= 2) return 'none';
  const p = (v: number) => `${(v * 100).toFixed(2)}%`;
  if (c <= 1) return `polygon(0 0,${p(c)} 0,0 ${p(c)})`;
  return `polygon(0 0,100% 0,100% ${p(c - 1)},${p(c - 1)} 100%,0 100%)`;
}

export function createCard(o: { onClose(): void; onGo(href: string): void }) {
  const card = $('ar-card');
  const fields = [...card.querySelectorAll<HTMLElement>('[data-f]')];
  let item: ArchiveItem | null = null;
  let seed = 1;

  $('ar-close').addEventListener('click', o.onClose);

  // Phone sheet: drag the grip or header down to dismiss; a short or slow pull springs back.
  let pull: { y: number; t: number; dy: number } | null = null;
  const grip = card.querySelectorAll<HTMLElement>('.ar-grip, .ar-card-h');
  grip.forEach((el) => {
    el.addEventListener('pointerdown', (e) => {
      if (!card.classList.contains('is-sheet') || (e.target as HTMLElement).closest('button')) return;
      pull = { y: e.clientY, t: performance.now(), dy: 0 };
      el.setPointerCapture(e.pointerId);
      card.classList.add('is-pulling');
    });
    el.addEventListener('pointermove', (e) => {
      if (!pull) return;
      pull.dy = Math.max(0, e.clientY - pull.y);
      card.style.setProperty('--drag', `${pull.dy.toFixed(0)}px`);
    });
    const end = () => {
      if (!pull) return;
      const fast = pull.dy / Math.max(1, performance.now() - pull.t) > 0.5;
      const go = pull.dy > 110 || (fast && pull.dy > 30);
      pull = null;
      card.classList.remove('is-pulling');
      if (go) o.onClose();
      else card.style.setProperty('--drag', '0px');
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  });
  $('ar-go').addEventListener('click', (e) => {
    e.preventDefault();
    o.onGo((e.currentTarget as HTMLAnchorElement).href);
  });

  const text: Record<string, (it: ArchiveItem) => string> = {
    code: (it) => it.code,
    kind: (it) => `${KIND_LABEL[it.kind]} · ${it.kind === 'article' ? 'ARTICLE' : it.kind === 'chapter' ? 'FICTION' : 'AUDIO'}`,
    title: (it) => it.title,
    en: (it) => it.titleEn,
    author: (it) => [it.author, it.series].filter(Boolean).join(' · '),
    status: (it) => STATUS_LABEL[it.status],
    topics: (it) => (it.topics.length ? it.topics.map((t) => '# ' + t).join('  ') : '—'),
    time: (it) => (it.kind === 'episode' && it.duration ? `时长 ${it.duration}` : `约 ${it.minutes} 分钟`),
    summary: (it) => it.summary || '（暂无摘要）',
    first: (it) => it.first,
  };

  return {
    show(it: ArchiveItem) {
      item = it;
      card.hidden = false;
      card.dataset.status = it.status;
      card.dataset.kind = it.kind;
      ($('ar-go') as HTMLAnchorElement).href = it.url;
      for (const f of fields) f.textContent = '';
    },
    /** u = wipe progress 0..1; each field decodes a little after the wipe front passes. */
    wipe(u: number, rect: CardRect) {
      if (!item) return;
      card.classList.toggle('is-sheet', rect.sheet);
      if (!rect.sheet) {
        card.style.left = `${rect.x}px`;
        card.style.top = `${rect.y}px`;
        card.style.width = `${rect.w}px`;
        card.style.height = `${rect.h}px`;
      } else card.style.left = card.style.top = card.style.width = card.style.height = '';
      // Same front as the shader: d = (x/w + y/h) / 2 < u·1.3 − 0.15.
      card.style.clipPath = diagonal(2 * (u * 1.3 - 0.15));
      card.classList.toggle('is-done', u >= 1);
      seed++;
      fields.forEach((f, i) => {
        const p = u >= 1 ? 1 : Math.max(0, Math.min(1, (u - 0.1 - i * 0.035) / 0.45));
        const final = text[f.dataset.f!](item!);
        const next = p >= 1 ? final : decodeText(final, p, seed + i);
        if (f.textContent !== next) f.textContent = next;
      });
    },
    hide() {
      item = null;
      card.style.setProperty('--drag', '0px');
      card.classList.remove('is-done');
      card.hidden = true;
    },
  };
}
