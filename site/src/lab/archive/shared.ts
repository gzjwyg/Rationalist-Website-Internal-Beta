// Helix geometry constants and the view contract, shared by the page script, the 3D scene and the 2D fallback.
// No three.js imports here: this ships in the small entry chunk.

import type { ArchiveItem } from './data.ts';
import type { Tier } from '../types.ts';

/** Slots per strand; two strands make 120 slabs. */
export const SLOTS = 60;
export const RADIUS = 6;
/** Angle and rise between consecutive slots on one strand. */
export const DTHETA = 0.45;
export const DY = 0.62;
/** Height of slot 0 above the floor. */
export const Y0 = 1.15;
export const SLAB_W = 2.2;
export const SLAB_H = (2.2 * 704) / 1024;
export const SLAB_T = 0.07;

/** Strand slot for each real item: spread through the lower helix, strands interleaved in height. */
export function homeSlots(items: ArchiveItem[]): number[] {
  const seen = [0, 0];
  return items.map((it) => (it.strand === 0 ? 4 : 7) + 6 * seen[it.strand]++);
}

export const elevation = (h: number) => Y0 + h * DY;

export interface OpenOptions {
  /** Screenshot mode: jump straight to this wipe progress (0..1) and stay there. */
  freezeAt?: number;
  /** Screenshot mode: hold the pointer tilt at this position (-1..1 across the slab). */
  tilt?: [number, number];
}

export interface IntroOptions {
  /** Returning visitor: a shorter, lower flight. */
  short?: boolean;
  /** Screenshot mode: hold the flight at this progress (0..1). */
  freezeAt?: number;
}

/** Where the open card should sit, in CSS pixels. */
export interface CardRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Phone layout: the slab sits above a bottom sheet instead of under the card. */
  sheet: boolean;
}

export interface ArchiveView {
  /** Fly to an item's slab (no opening). */
  focus(id: string, instant?: boolean): void;
  open(id: string, opts?: OpenOptions): void;
  close(): void;
  /** Matching ids glide to the front strand; null restores the helix. */
  filter(ids: Set<string> | null, instant?: boolean): void;
  /** Step along the front strand (arrow keys). */
  step(d: number): void;
  /** Switch to the opposite strand. */
  turn(d: number): void;
  hover(id: string | null): void;
  setTier?(t: Tier): void;
  pause?(p: boolean): void;
  render?(): void;
  intro?(opts?: IntroOptions): void;
}

export interface ViewCallbacks {
  onHover(item: ArchiveItem | null): void;
  /** Card should appear (rect) and its wipe progress is u (0..1). */
  onWipe(item: ArchiveItem, u: number, rect: CardRect): void;
  /** A slab has started flying out. */
  onFly?(item: ArchiveItem): void;
  onOpenStart(item: ArchiveItem): void;
  onClosed(): void;
  onDepth(h: number): void;
  onTier(t: Tier): void;
  onFrame?(ms: number, calls: number): void;
  /** The opening flight has landed. */
  onIntroEnd?(): void;
  /** Open-card pointer tilt: rotations (rad), pointer position (-1..1), glint strength, CSS perspective. */
  onTilt?(ry: number, rx: number, x: number, y: number, glint: number, perspective: number, sheet: boolean): void;
}
