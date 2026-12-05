// Build-time only: picks the episode shown in /lab/comms/ and flattens it into the JSON the page embeds.

import type { Show } from '../../lib/content/types.ts';

export interface CommsBlock {
  n: number;
  start: number;
  /** Speaker label from the transcript ("A", "B"); empty if the block has none. */
  speaker: string;
  zh: string;
  en: string;
}

export interface CommsEpisode {
  key: string;
  url: string;
  title: string;
  titleEn: string;
  show: string;
  showEn: string;
  showUrl: string;
  audio: string;
  /** Seconds, from meta.duration; 0 when unknown (the audio element fills it in). */
  duration: number;
  published: string;
  blocks: CommsBlock[];
}

export interface CommsData {
  /** The episode rendered at build time (channels[0]); null when the build has none. */
  episode: CommsEpisode | null;
  /** Every playable episode of the same show (capped), for the frequency picker and `?ep=<key>`. */
  channels: CommsEpisode[];
}

const MAX_CHANNELS = 8;

const SPEAKER = /^([A-Za-z0-9一-鿿]{1,8})\s*[：:]\s*/;

function parseDuration(d: string | undefined): number {
  if (!d) return 0;
  return d.split(':').reduce((s, part) => s * 60 + (Number(part) || 0), 0);
}

function split(text: string): { speaker: string; text: string } {
  const m = text.match(SPEAKER);
  return m ? { speaker: m[1], text: text.slice(m[0].length) } : { speaker: '', text };
}

const playable = (e: Show['episodes'][number]) => !!e.meta.audio_url && e.blocks.some((b) => b.start !== undefined);

function flatten(s: Show, e: Show['episodes'][number]): CommsEpisode {
  const blocks = e.blocks
    .filter((b) => b.start !== undefined)
    .map((b) => {
      const zh = split(b.zhText);
      const en = split(b.enText);
      return { n: b.n, start: b.start!, speaker: zh.speaker || en.speaker, zh: zh.text, en: en.text };
    });
  return {
    key: e.key,
    url: e.url,
    title: e.meta.title,
    titleEn: e.meta.title_en,
    show: s.meta.title,
    showEn: s.meta.title_en,
    showUrl: s.url,
    audio: e.meta.audio_url!,
    duration: parseDuration(e.meta.duration),
    published: e.meta.published ?? e.meta.source_published ?? '',
    blocks,
  };
}

/** The first show with a playable episode (audio plus timestamped blocks) and its playable episodes. */
export function buildCommsData(shows: Show[]): CommsData {
  const s = shows.find((sh) => sh.episodes.some(playable));
  if (!s) return { episode: null, channels: [] };
  const channels = s.episodes.filter(playable).slice(0, MAX_CHANNELS).map((e) => flatten(s, e));
  return { episode: channels[0], channels };
}
