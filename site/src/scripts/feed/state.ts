import { load, save } from '../store.ts';
import type { Card } from './types.ts';

export type Progress = Record<string, { block: number; total: number }>;
export const readShare = (progress: Progress, url: string) => {
  const p = progress[url];
  return p && p.total > 0 ? p.block / p.total : 0;
};

// ---- the reader's own state ---------------------------------------------------------------------------

export interface Likes {
  [id: string]: { t: string; topics?: string[] };
}
export interface Saves {
  [id: string]: { t: string; title: string; url: string; at: number };
}
export const store = {
  likes: () => load<Likes>('feed:likes', {}),
  saves: () => load<Saves>('feed:saves', {}),
  hidden: () => new Set(load<string[]>('feed:hidden', [])),
};
export function visitorSeed(): string {
  let s = load<string | null>('feed:seed', null);
  if (!s) save('feed:seed', (s = Math.random().toString(36).slice(2, 10)));
  return s;
}

/** Saved cards for /me/, newest first. */
export function savedCards(): (Saves[string] & { id: string })[] {
  return Object.entries(store.saves())
    .map(([id, s]) => ({ ...s, id }))
    .sort((a, b) => b.at - a.at);
}

export function unsave(id: string) {
  const saves = store.saves();
  delete saves[id];
  save('feed:saves', saves);
}

export const cards = new WeakMap<HTMLElement, Card>();
