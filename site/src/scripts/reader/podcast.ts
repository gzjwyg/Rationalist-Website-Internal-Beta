import type { ReaderContext } from './context.ts';
import { $ } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { reader, blocks } = ctx;
  // ---- podcast transcript sync -------------------------------------------------------
  const audio = $<HTMLAudioElement>('audio[data-player]');
  if (!audio) return;
  const timed = blocks.filter((b) => b.dataset.start !== undefined);
  const follow = $<HTMLInputElement>('[data-follow]');
  let playing: HTMLElement | null = null;
  reader.addEventListener('click', (e) => {
    const ts = (e.target as HTMLElement).closest<HTMLElement>('[data-seek]');
    if (!ts) return;
    audio.currentTime = Number(ts.dataset.seek);
    void audio.play();
  });
  audio.addEventListener('timeupdate', () => {
    const t = audio.currentTime;
    let hit: HTMLElement | null = null;
    for (const b of timed) if (Number(b.dataset.start) <= t) hit = b;
    if (hit === playing) return;
    playing?.classList.remove('playing');
    playing = hit;
    if (!hit) return;
    hit.classList.add('playing');
    if (follow?.checked && !audio.paused) hit.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
}
