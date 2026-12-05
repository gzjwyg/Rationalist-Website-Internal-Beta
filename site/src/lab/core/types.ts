// Shapes shared by the build-time data step, the 3D core, the 2D fallback and the chat controller.

import type { Tier } from '../types.ts';

/** One point of the evidence field. k: source kind; c: HPMOR chapter (hpmor only). */
export interface EvItem {
  k: 'hpmor' | 'article' | 'fiction' | 'podcast' | 'faq' | 'directory' | 'term';
  t: string;
  u: string;
  c?: number;
}

export interface CoreData {
  items: EvItem[];
  /** HPMOR chapter count the Ask index covers (config.ts ASK.works). */
  chapters: number;
  /** Real counts, for the readout. */
  counts: { site: number; terms: number; hpmor: number };
}

export type Mode = 'idle' | 'listening' | 'thinking' | 'answering' | 'answered' | 'insufficient' | 'refused' | 'error';

export type ScopeKey = 'hpmor' | 'library' | 'all';

/** A citation as the core shows it: a satellite that may lock into orbit. */
export interface SatSpec {
  n: number;
  label: string;
  /** Index into CoreData.items the satellite detaches from. */
  from: number;
}

/** What the controller asks of whichever view (3D or 2D) draws the core. */
export interface CoreView {
  setMode(m: Mode): void;
  keystroke(): void;
  /** One streamed token: a spark flies from the core to (x, y) on screen. */
  spark(x: number, y: number): void;
  /** Citations arrived: satellites leave the evidence field. */
  detach(sats: SatSpec[]): void;
  /** `done` arrived: satellites lock into orbit (covered) or fall back (not covered). */
  resolve(covered: boolean): void;
  clearSatellites(): void;
  setScope(s: ScopeKey): void;
  /** Reading progress; null = finished. */
  setSpoiler(ch: number | null): void;
  setLayout(panelOpen: boolean): void;
  highlight(n: number | null): void;
  /** Not covered and nothing cited: recently scanned evidence rises as candidates and falls back. */
  probe?(): void;
  /** Advances the simulation (seconds); render draws the current state. */
  advance(dt: number): void;
  render(): void;
  resize(): void;
  setTier?(t: Tier): void;
  drawCalls?(): number;
}

export const SOURCE_LABEL: Record<string, string> = {
  hpmor: 'HPMOR',
  article: '文章',
  reddit: 'Reddit',
  review: '书评',
  podcast: '播客',
  faq: '问答',
  other: '资料',
};
