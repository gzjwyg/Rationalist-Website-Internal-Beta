// Corner HUD: clock, visitor code, coordinates, concept search, sound and quality settings.

import type { LabData, Tier, View } from './types.ts';
import { isMuted, onMuteChange, setMuted, startDrone, stopDrone, tick, unlockAudio } from './audio.ts';
import { decode } from './holo.ts';
import { save } from './store.ts';

const $ = (id: string) => document.getElementById(id)!;

export interface HudOptions {
  data: LabData;
  code: string;
  frozen: boolean;
  tier: Tier | null;
  getView(): View | null;
  onTier(choice: Tier | 'auto'): void;
  onReplay(): void;
}

/** Ranks nodes against a query: exact > prefix > contains, zh before en. */
export function search(data: LabData, q: string): string[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const scored: { id: string; score: number }[] = [];
  for (const n of data.nodes) {
    const zh = n.zh.toLowerCase(), en = n.en.toLowerCase();
    let score = 0;
    if (zh === s || en === s || n.id === s) score = 100;
    else if (zh.startsWith(s) || en.startsWith(s)) score = 60;
    else if (zh.includes(s) || en.includes(s) || n.id.includes(s)) score = 40;
    else if (n.note.toLowerCase().includes(s)) score = 10;
    if (score) scored.push({ id: n.id, score: score + (n.kind === 'term' ? 5 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.id);
}

/** Rolls a numeric readout up from zero. */
function countUp(el: HTMLElement, frozen: boolean, ms = 1200) {
  const target = Number(el.textContent) || 0;
  if (frozen) return;
  const t0 = performance.now();
  const step = (now: number) => {
    const u = Math.min(1, (now - t0) / ms);
    el.textContent = String(Math.round(target * (1 - Math.pow(1 - u, 3)))).padStart(String(target).length, '0');
    if (u < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function createHud(o: HudOptions) {
  const byId = new Map(o.data.nodes.map((n) => [n.id, n]));

  // Clock (frozen to a fixed time in screenshot mode so shots are reproducible).
  const clock = $('hud-clock');
  const pad = (n: number) => String(n).padStart(2, '0');
  const tickClock = () => {
    const d = o.frozen ? new Date(2026, 9, 11, 20, 48, 6) : new Date();
    clock.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };
  tickClock();
  if (!o.frozen) setInterval(tickClock, 1000);

  const coord = $('hud-coord');
  const fmt = (v: number) => (v < 0 ? '-' : '+') + Math.abs(v).toFixed(1).padStart(5, '0');

  // Search.
  const input = $('lab-q') as HTMLInputElement;
  const hits = $('lab-hits');
  let results: string[] = [];
  const renderHits = () => {
    hits.replaceChildren(
      ...results.slice(0, 6).map((id) => {
        const n = byId.get(id)!;
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.id = id;
        b.innerHTML = '<b></b><span></span>';
        b.children[0].textContent = n.zh;
        b.children[1].textContent = n.en;
        li.append(b);
        return li;
      }),
    );
    hits.hidden = results.length === 0;
  };
  input.addEventListener('input', () => {
    results = search(o.data, input.value);
    o.getView()?.filter(input.value.trim() ? new Set(results) : null);
    renderHits();
    tick(1.4);
  });
  $('lab-search').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!results[0]) return;
    fly(results[0]);
  });
  hits.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.id) fly(b.dataset.id);
  });
  const fly = (id: string) => {
    hits.hidden = true;
    input.blur();
    o.getView()?.filter(null);
    o.getView()?.flyTo(id);
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== input && !document.body.dataset.phase?.match(/boot|calib/)) {
      e.preventDefault();
      input.focus();
    }
  });

  // Sound toggle (also unlocks audio, since it is a gesture).
  const sound = $('lab-sound');
  const paintSound = (m: boolean) => {
    sound.setAttribute('aria-pressed', String(!m));
    sound.querySelector('b')!.textContent = m ? '关' : '开';
  };
  paintSound(isMuted());
  onMuteChange(paintSound);
  sound.addEventListener('click', () => {
    unlockAudio();
    const m = !isMuted();
    setMuted(m);
    if (m) stopDrone();
    else startDrone();
  });

  // Settings menu.
  const btn = $('lab-settings-btn');
  const menu = $('lab-settings');
  btn.addEventListener('click', () => {
    menu.hidden = !menu.hidden;
    btn.setAttribute('aria-expanded', String(!menu.hidden));
  });
  const tierBtns = [...$('lab-tier').querySelectorAll<HTMLButtonElement>('button')];
  const paintTier = (choice: string, actual: Tier | null) => {
    tierBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tier === choice)));
    $('lab-tier-now').textContent = actual ? `当前 / ACTIVE: ${actual.toUpperCase()}` : '2D 静态版 / STATIC';
  };
  let choice = o.tier ? 'auto' : 'static';
  tierBtns.forEach((b) =>
    b.addEventListener('click', () => {
      choice = b.dataset.tier!;
      save('tier', choice === 'auto' ? '' : choice);
      o.onTier(choice as Tier | 'auto');
    }),
  );
  $('lab-replay').addEventListener('click', o.onReplay);

  return {
    show(frozen: boolean) {
      $('lab-hud').hidden = false;
      void decode($('hud-code'), o.code, frozen, 900);
      countUp($('hud-nodes'), frozen);
    },
    /** Readouts and the rulers/brackets follow the camera. */
    camera(x: number, z: number, yaw: number, pitch: number) {
      coord.textContent = `${fmt(x)} ${fmt(z)}`;
      const st = document.body.style;
      st.setProperty('--cam-yaw', ((yaw * 180) / Math.PI).toFixed(2));
      st.setProperty('--cam-pitch', ((pitch * 180) / Math.PI).toFixed(2));
      st.setProperty('--cam-x', x.toFixed(2));
      st.setProperty('--cam-z', z.toFixed(2));
    },
    tier(actual: Tier | null, saved: Tier | null) {
      choice = saved ?? (actual ? 'auto' : 'static');
      paintTier(choice, actual);
    },
    /** The visitor has dragged once: the gesture row dims but stays. */
    hideHint() {
      $('lab-hint').classList.add('is-used');
    },
  };
}
