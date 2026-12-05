// Shapes shared by the build-time data step, the WebGL map and the 2D fallback.

export type { Tier } from '../types.ts';

export interface Faction {
  key: string;
  name: string;
  en: string;
  color: string;
  /** Section page, or the platform's first entry for foreign civilisations. */
  url: string;
  foreign: boolean;
}

/** Faction index of glossary terms (unowned resources) and of unsurveyed chapters. */
export const F_RESOURCE = -1;
export const F_UNSURVEYED = -2;

export interface GSystem {
  /** Piece key, e.g. "library/noticing-confusion". */
  k: string;
  /** Title (Chinese). */
  t: string;
  /** English title, when known. */
  e?: string;
  /** Faction index, or F_RESOURCE / F_UNSURVEYED. */
  f: number;
  x: number;
  y: number;
  /** Colonisation day (days since `start`). */
  d: number;
  /** Date string shown in the panel. */
  dt?: string;
  u?: string;
  /** 1 when `u` is an external site. */
  ext?: 1;
  /** Status badge. */
  s?: string;
  /** Short line: summary, description or note. */
  l?: string;
  /** Group: work / show title, platform, or 文库. */
  g: string;
  /** Label importance 0..3. */
  i: number;
  /** Chapter / episode number. */
  n?: number;
  /** Podcast minutes. */
  m?: number;
}

/** [a, b, kind]: 0 consecutive chapters / episodes, 1 reading guide, 2 piece → glossary term. */
export type Lane = [number, number, 0 | 1 | 2];

export interface GalaxyData {
  start: string;
  today: string;
  /** Days from start to today. */
  span: number;
  factions: Faction[];
  systems: GSystem[];
  lanes: Lane[];
  /** Podcast resource: minutes when every episode has a duration, otherwise episode count. */
  podMinutes: boolean;
  terms: number;
  /** Title of the frontier work (unsurveyed chapters), if any. */
  frontier: string;
}
