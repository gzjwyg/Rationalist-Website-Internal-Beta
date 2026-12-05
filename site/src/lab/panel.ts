// The glass side panel (a bottom sheet on phones). DOM only, shared by the 3D and 2D views.

import type { LabData } from './types.ts';
import { DOMAIN_LABEL } from './types.ts';
import { glass } from './audio.ts';
import { decode } from './holo.ts';

const $ = (id: string) => document.getElementById(id)!;

export function createPanel(data: LabData, go: (id: string) => void, close: () => void) {
  const panel = $('lab-panel');
  const linksEl = $('panel-links');
  const neighbours = data.nodes.map(() => new Set<number>());
  for (let k = 0; k < data.links.length; k += 3) {
    neighbours[data.links[k]].add(data.links[k + 1]);
    neighbours[data.links[k + 1]].add(data.links[k]);
  }

  $('lab-close').addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) close();
  });
  linksEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.id) go(b.dataset.id);
  });
  $('panel-go').addEventListener('click', (e) => {
    e.preventDefault();
    decrypt((e.currentTarget as HTMLAnchorElement).href);
  });

  return {
    show(i: number, frozen = false) {
      const n = data.nodes[i];
      $('panel-domain').textContent = `${DOMAIN_LABEL[n.domain] ?? n.domain} · ${n.kind === 'name' ? 'NAME' : 'TERM'} · ${n.id}`;
      $('panel-zh').textContent = n.zh;
      $('panel-en').textContent = n.en;
      $('panel-note').textContent = n.note || '（暂无说明）';
      linksEl.replaceChildren(
        ...[...neighbours[i]].slice(0, 8).map((j) => {
          const li = document.createElement('li');
          const b = document.createElement('button');
          b.type = 'button';
          b.dataset.id = data.nodes[j].id;
          b.innerHTML = '<b></b><span></span>';
          b.children[0].textContent = data.nodes[j].zh;
          b.children[1].textContent = data.nodes[j].en;
          li.append(b);
          return li;
        }),
      );
      if (!neighbours[i].size) linksEl.innerHTML = '<li class="lab-none">—</li>';
      ($('panel-go') as HTMLAnchorElement).href = `/glossary/#${encodeURIComponent(n.id)}`;
      panel.hidden = false;
      document.body.classList.add('is-panel');
      panel.classList.remove('is-in');
      if (frozen) panel.classList.add('is-in');
      else requestAnimationFrame(() => requestAnimationFrame(() => panel.classList.add('is-in')));
      // Decode effect: glyphs resolve into the real text, title first.
      void decode($('panel-zh'), n.zh, frozen, 650);
      void decode($('panel-en'), n.en, frozen, 800);
      void decode($('panel-domain'), $('panel-domain').textContent!, frozen, 700);
      void decode($('panel-note'), n.note || '（暂无说明）', frozen, 1100);
      glass();
    },
    hide() {
      panel.classList.remove('is-in');
      document.body.classList.remove('is-panel');
      setTimeout(() => {
        if (!panel.classList.contains('is-in')) panel.hidden = true;
      }, 400);
    },
  };
}

/** A short "decryption" wipe before leaving for the glossary. */
export function decrypt(href: string) {
  const wipe = $('lab-wipe');
  wipe.classList.add('is-on');
  glass();
  setTimeout(() => (location.href = href), 650);
}
