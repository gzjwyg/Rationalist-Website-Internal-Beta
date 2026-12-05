// Shapes shared by the build-time data step, the WebGL sky and the 2D fallback.

export type { Tier } from '../types.ts';

export interface StarsChapter {
  n: number;
  title: string;
  url: string;
}

/** One work as the constellation sees it: `total` stars, of which `chapters` exist on the site. */
export interface StarsWork {
  /** Work slug, used for `rw:read:<key>`. */
  key: string;
  /** Spoiler key, used for `rw:spoiler:<spoiler>`. */
  spoiler: string;
  title: string;
  titleEn: string;
  url: string;
  total: number;
  chapters: StarsChapter[];
}

export interface StarsData {
  works: StarsWork[];
  /** Key of the work shown without `?work=`. */
  fallback: string;
}

/** 0 not on the site, 1 on the site but unread, 2 read, 3 next unread (下一站). */
export type ChapterState = 0 | 1 | 2 | 3;

export interface ChapterStar {
  n: number;
  title: string | null;
  url: string | null;
  state: ChapterState;
}
