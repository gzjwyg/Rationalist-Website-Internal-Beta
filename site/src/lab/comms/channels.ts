// Episode picker: every playable episode of the show is a "frequency". The build renders the first;
// `?ep=<key>` re-renders the page's episode DOM from the embedded JSON before the HUD binds to it.
// With a single episode the picker stays hidden.

import type { CommsEpisode } from './data.ts';

const $ = (id: string) => document.getElementById(id);
const pad = (n: number) => String(n).padStart(2, '0');
const mmss = (t: number) => {
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return `${h ? `${h}:${pad(m)}` : m}:${pad(Math.floor(t % 60))}`;
};
/** A stable, purely decorative dial frequency for channel i. */
export const freqOf = (i: number) => (96.4 + i * 2.7).toFixed(1);

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string, parent?: Element) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.append(e);
  return e;
}

/** The channel the URL asks for, else the first. */
export function pickChannel(channels: CommsEpisode[], key: string | null): CommsEpisode | null {
  return channels.find((c) => c.key === key) ?? channels[0] ?? null;
}

/** Rewrites the build-time episode markup (title, log, scrubber markers, audio) for another channel. */
export function renderChannel(ep: CommsEpisode) {
  const kicker = document.querySelector('.cm-kicker');
  if (kicker) kicker.textContent = `INCOMING · ${ep.showEn.toUpperCase()} · ${ep.show}`;
  for (const [id, text] of [['cm-title', ep.title], ['cm-title-en', ep.titleEn]]) {
    const el = $(id);
    if (el) el.textContent = el.dataset.text = text;
  }
  document.title = `${ep.title} · 深空通讯`;
  const full = document.querySelector<HTMLAnchorElement>('.cm-panel-head a');
  if (full) full.href = ep.url;
  ($('cm-audio') as HTMLAudioElement).src = ep.audio;
  $('cm-pk')!.textContent = `0/${ep.blocks.length}`;
  const log = $('cm-log')!;
  log.textContent = '';
  const scrub = $('cm-scrub')!;
  scrub.querySelectorAll('.cm-marker').forEach((m) => m.remove());
  const head = $('cm-head');
  ep.blocks.forEach((b, i) => {
    const li = h('li', 'cm-row is-pending', undefined, log);
    li.dataset.i = String(i);
    li.dataset.spk = b.speaker;
    const btn = h('button', 'cm-row-btn', undefined, li);
    btn.type = 'button';
    btn.dataset.seek = String(b.start);
    btn.setAttribute('aria-label', `跳到 ${mmss(b.start)}`);
    h('span', 'cm-row-meta', `PKT ${pad(i + 1)} · ${mmss(b.start)} · ${b.speaker || '—'}`, btn);
    h('span', 'cm-zh', b.zh, btn).dataset.text = b.zh;
    h('span', 'cm-en', b.en, btn);
    const m = h('button', 'cm-marker');
    m.type = 'button';
    m.dataset.seek = String(b.start);
    m.dataset.spk = b.speaker;
    m.setAttribute('aria-label', `第 ${i + 1} 段 ${mmss(b.start)}`);
    m.title = `跳到第 ${i + 1} 段 · ${mmss(b.start)}`;
    h('span', '', pad(i + 1), m);
    scrub.insertBefore(m, head);
  });
}

/** Fills the frequency list; `onPick` gets the target URL (the caller plays a retune, then navigates). */
export function buildPicker(channels: CommsEpisode[], current: CommsEpisode, onPick: (href: string) => void) {
  const host = $('cm-freqs');
  if (!host || channels.length < 2) return;
  h('p', '', '切换节目 · FREQ', host);
  channels.forEach((c, i) => {
    const a = h('a', 'cm-freq ui-btn', undefined, host);
    a.title = c === current ? '正在接收' : `切换到《${c.title}》`;
    a.href = i ? `?ep=${encodeURIComponent(c.key)}` : location.pathname;
    if (c === current) a.setAttribute('aria-current', 'true');
    h('b', '', `${freqOf(i)}`, a);
    h('span', '', c.title, a);
    a.addEventListener('click', (e) => {
      e.preventDefault();
      if (c !== current) onPick(a.href);
    });
  });
  host.hidden = false;
}
