// Picks a quality tier from device hints; the frame-time probe in the scene can lower it later.
// Medium is the ceiling on every lab page: the old high tier doubled the cost for little visible gain.

import type { Tier } from './types.ts';
import { load } from './store.ts';

export const TIERS: Tier[] = ['medium', 'low'];

export function savedTier(): Tier | null {
  const t = load('tier');
  return TIERS.includes(t as Tier) ? (t as Tier) : null;
}

export function guessTier(): Tier {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 4;
  const mem = nav.deviceMemory ?? 4;
  const dpr = window.devicePixelRatio || 1;
  const small = Math.min(innerWidth, innerHeight) < 600;
  if (cores <= 4 || mem <= 2 || (small && dpr > 2.5 && cores < 6)) return 'low';
  return 'medium';
}

export function pickTier(): Tier {
  return savedTier() ?? guessTier();
}

/** Per-tier knobs read by the scene. `psize` is the particle texture side (particles = psize²). */
export const TIER_SETTINGS: Record<
  Tier,
  { dpr: number; lens: boolean; names: boolean; terrain: number; fps: number; psize: number }
> = {
  medium: { dpr: 1.5, lens: true, names: true, terrain: 150, fps: 0, psize: 313 }, // 98k
  low: { dpr: 1, lens: false, names: false, terrain: 90, fps: 30, psize: 181 }, // 32k
};

export function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}
