import type { QUESTIONS } from '../../lib/calibration.ts';
import type { FeedCard, FeedType } from '../../lib/feed.ts';

export type Question = (typeof QUESTIONS)[number];
export type CalibCard = { t: 'calib'; id: string; q: Question };
export type Card = FeedCard | CalibCard;
export type SourceType = FeedType | 'calib';

export interface Tab {
  label: string;
  pattern: SourceType[];
  keep?: (c: Card) => boolean;
}

export type Index = Record<FeedType, { total: number; pages: number }>;
