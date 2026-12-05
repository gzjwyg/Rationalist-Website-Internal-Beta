import { creditListen } from '../progress.ts';

import type { ReaderContext } from './context.ts';
import { $ } from './dom.ts';

export function init(ctx: ReaderContext) {
  const { reader, data: d, facts, blocks, settle } = ctx;
  // ---- podcast transcript sync -------------------------------------------------------
  const audio = $<HTMLAudioElement>('audio[data-player]');
  if (audio) {
    const timed = blocks.filter((b) => b.dataset.start !== undefined);
    const follow = $<HTMLInputElement>('[data-follow]');
    let playing: HTMLElement | null = null;
    reader.addEventListener('click', (e) => {
      const ts = (e.target as HTMLElement).closest<HTMLElement>('[data-seek]');
      if (!ts) return;
      audio.currentTime = Number(ts.dataset.seek);
      void audio.play();
    });
    // Episodes also count by minutes actually played.
    let played = 0;
    let lastT = audio.currentTime;
    let listened = false;
    audio.addEventListener('timeupdate', () => {
      const t = audio.currentTime;
      if (!audio.paused && t > lastT && t - lastT < 2) played += t - lastT;
      lastT = t;
      settle.listen(played, audio.duration || 0);
      if (!listened && d.key && audio.duration && played >= audio.duration * 0.8)
        listened = !!creditListen(facts, played / 60) || true;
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

}
