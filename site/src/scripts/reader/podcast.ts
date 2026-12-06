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
  let followedPart: HTMLDetailsElement | null = null;
  let autoOpened: HTMLDetailsElement | null = null;
  function sync(force = false) {
    const t = audio!.currentTime;
    let hit: HTMLElement | null = null;
    for (const b of timed) if (Number(b.dataset.start) <= t) hit = b;
    const changed = hit !== playing;
    if (changed) {
      playing?.classList.remove('playing');
      playing = hit;
      hit?.classList.add('playing');
    }
    if (!hit || !follow?.checked || !(force || (changed && !audio!.paused))) return;
    const part = hit.closest<HTMLDetailsElement>('details[data-transcript-part]');
    if (part) {
      const moved = part !== followedPart;
      if (moved && autoOpened && autoOpened !== part) { autoOpened.open = false; autoOpened = null; }
      if (!part.open && (moved || force)) { part.open = true; autoOpened = part; }
      followedPart = part;
      if (!part.open) return;
    }
    hit.scrollIntoView({block:'center',behavior:'instant'});
  }
  function revealAnchor() {
    if (!/^#p-\d+$/.test(location.hash)) return;
    const target = document.getElementById(location.hash.slice(1));
    const part = target?.closest<HTMLDetailsElement>('details[data-transcript-part]');
    if (part && target) { part.open = true; target.scrollIntoView({block:'center'}); }
  }
  revealAnchor();
  window.addEventListener('hashchange',revealAnchor);
  audio.addEventListener('timeupdate',() => sync());
  for (const name of ['playing','seeking']) audio.addEventListener(name,() => sync(true));
  follow?.addEventListener('change',() => { if (follow.checked) sync(true); });
}
