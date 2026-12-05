// Skill ids that at least one piece trains (for the daily missions' featured skill). Computed once
// per build: the layout asks on every page.

import type { SiteData } from './content/types.ts';

const cache = new WeakMap<SiteData, string[]>();

export function liveSkills(data: SiteData): string[] {
  let s = cache.get(data);
  if (!s) cache.set(data, (s = [...new Set([...data.pieces.values()].flatMap((p) => p.skills))]));
  return s;
}
