(() => {
  const audio = document.getElementById("audio");
  const follow = document.getElementById("follow");
  const status = document.getElementById("audio-status");
  const player = document.querySelector(".player");
  const cues = Array.from(document.querySelectorAll(".cue[data-ms]"));
  const times = cues.map(cue => Number(cue.dataset.ms) / 1000);
  const ends = cues.map(cue => Number(cue.dataset.endMs) / 1000);
  let active = -1;
  let pendingSeek = null;
  let followedPart = null;
  let autoOpened = null;

  function indexAt(seconds) {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (times[mid] <= seconds) lo = mid + 1;
      else hi = mid;
    }
    const index = lo - 1;
    return index >= 0 && seconds < ends[index] ? index : -1;
  }

  function reveal(cue) {
    const box = cue.getBoundingClientRect();
    const top = player.getBoundingClientRect().height + 16;
    if (box.top < top || box.top > window.innerHeight - 100) {
      window.scrollBy({top: box.top - top, behavior: "instant"});
    }
  }

  function synchronize(reposition = false) {
    const index = indexAt(pendingSeek ?? audio.currentTime);
    const changed = index !== active;
    if (changed) {
      if (active >= 0) cues[active].removeAttribute("aria-current");
      if (index >= 0) cues[index].setAttribute("aria-current", "true");
      active = index;
    }
    if (index < 0 || !follow.checked || !(reposition || (changed && !audio.paused))) return;
    const cue = cues[index];
    const part = cue.closest("details[data-transcript-part]");
    if (part) {
      const moved = part !== followedPart;
      if (moved && autoOpened && autoOpened !== part) {
        autoOpened.open = false;
        autoOpened = null;
      }
      if (!part.open && (moved || reposition)) { part.open = true; autoOpened = part; }
      followedPart = part;
      if (!part.open) return;
    }
    reveal(cue);
  }

  function report(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  document.addEventListener("click", event => {
    const target = event.target.closest("[data-jump]");
    if (!target) return;
    event.preventDefault();
    const seconds = times[Number(target.dataset.jump)];
    if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
      audio.currentTime = seconds;
    } else {
      pendingSeek = seconds;
    }
    const chapters = target.closest("details.chapters");
    if (chapters) chapters.open = false;
    if (chapters && !follow.checked) {
      const cue = cues[Number(target.dataset.jump)];
      const part = cue.closest("details[data-transcript-part]");
      if (part) part.open = true;
      reveal(cue);
    }
    synchronize(Boolean(chapters));
    audio.play().catch(error => {
      if (error.name !== "AbortError") report("请点播放器的播放键继续收听。");
    });
  });
  audio.addEventListener("loadedmetadata", () => {
    if (pendingSeek !== null) {
      audio.currentTime = pendingSeek;
      pendingSeek = null;
    }
    synchronize();
  });
  for (const name of ["timeupdate", "seeked", "ended"]) {
    audio.addEventListener(name, () => synchronize());
  }
  audio.addEventListener("seeking", () => synchronize(true));
  audio.addEventListener("playing", () => { report(""); synchronize(true); });
  audio.addEventListener("error", () => report("音频暂时无法载入，请刷新后重试。"));
  follow.addEventListener("change", () => synchronize(follow.checked));
  function openCueLink() {
    if (!/^#cue-\d+$/.test(location.hash)) return;
    const target = document.getElementById(location.hash.slice(1));
    const part = target?.closest("details[data-transcript-part]");
    if (part) { part.open = true; target.scrollIntoView({block:"center"}); }
  }
  window.addEventListener("hashchange", openCueLink);
  openCueLink();
  if (audio.error) report("音频暂时无法载入，请刷新后重试。");
  synchronize();
})();
