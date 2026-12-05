import { QUESTIONS, calibrationHistory } from '../../lib/calibration.ts';
import type { FeedCard, PieceCard } from '../../lib/feed.ts';
import type { Difficulty } from '../../lib/progression.ts';
import { challenge } from '../../lib/progression.ts';
import { readerRank } from '../challenge.ts';
import { load } from '../store.ts';

import { hash, rng, shuffle } from './random.ts';
import type { Progress } from './state.ts';
import { readShare, store } from './state.ts';
import type { Card, Index, SourceType, Tab } from './types.ts';

class Source {
  private queue: Card[] = [];
  private later: Card[] = [];
  private pages: number[];
  done = false;

  constructor(
    readonly type: SourceType,
    index: Index,
    private r: () => number,
    private keep: ((c: Card) => boolean) | undefined,
    private hidden: Set<string>,
    private progress: Progress,
    private affinity: Map<string, number>,
    private mix: boolean,
  ) {
    const n = type === 'calib' ? 0 : index[type].pages;
    // Pieces stay newest first (unless 换一批 asked to mix them); everything else comes in a
    // shuffled page order.
    this.pages = Array.from({ length: n }, (_, i) => i);
    if (type !== 'piece' || mix) this.pages = shuffle(this.pages, r);
    if (type === 'calib') {
      const answered = new Set(calibrationHistory().map((e) => e.q));
      const qs = shuffle(QUESTIONS, r);
      this.queue = [...qs.filter((q) => !answered.has(q.id)), ...qs.filter((q) => answered.has(q.id))].map((q) => ({ t: 'calib', id: `c:${q.id}`, q }));
      this.queue = this.queue.filter((c) => this.ok(c));
    }
  }

  private ok(c: Card) {
    return !this.hidden.has(c.id) && (!this.keep || this.keep(c));
  }

  private loading: Promise<void> | null = null;

  /** Starts loading the first page now, so all types download in parallel. */
  prime() {
    if (!this.queue.length && this.pages.length) void this.fill();
  }

  private fill(): Promise<void> {
    return (this.loading ??= this.load().finally(() => (this.loading = null)));
  }

  private async load() {
    while (!this.queue.length && this.pages.length) {
      const n = this.pages.shift()!;
      let cards: FeedCard[] = [];
      try {
        cards = await (await fetch(`/data/feed/${this.type}-${n}.json`)).json();
      } catch {
        continue;
      }
      cards = cards.filter((c) => this.ok(c));
      if (this.type === 'piece') {
        // Unread first: liked topics and pieces at the right difficulty for the reader first among
        // them (docs/PROGRESSION.md#difficulty-and-skills); fully read pieces go to the end.
        const level = { fit: 2, stretch: 1.5, easy: 0, hard: -1 } as const;
        const score = (c: PieceCard) =>
          c.topics.reduce((s, t) => s + (this.affinity.get(t) ?? 0), 0) + level[challenge(c.d as Difficulty, readerRank(c.skills))];
        const pcs = cards as PieceCard[];
        let unread = pcs.filter((c) => readShare(this.progress, c.url) < 0.9);
        // 换一批: a random nudge lets other unread pieces come first, still mostly by fit.
        const jitter = new Map(unread.map((c) => [c, this.mix ? this.r() * 2 : 0]));
        if (this.mix) unread = shuffle(unread, this.r);
        unread.sort((a, b) => score(b) + jitter.get(b)! - score(a) - jitter.get(a)!);
        this.queue.push(...unread);
        this.later.push(...pcs.filter((c) => readShare(this.progress, c.url) >= 0.9));
      } else this.queue.push(...shuffle(cards, this.r));
    }
    if (!this.queue.length && this.later.length) this.queue.push(...this.later.splice(0));
  }

  async take(): Promise<Card | null> {
    if (!this.queue.length) await this.fill();
    const c = this.queue.shift() ?? null;
    if (!c) this.done = true;
    return c;
  }
}

export class Composer {
  private sources = new Map<SourceType, Source>();
  private i = 0;
  served = 0;

  constructor(
    private tab: Tab,
    index: Index,
    seed: string,
  ) {
    const r = rng(hash(seed));
    // A seed with an extra part comes from 换一批 / 换个顺序 (see freshSeed): mix the pieces too.
    const mix = seed.split(':').length > 3;
    const hidden = store.hidden();
    const progress = load<Progress>('progress', {});
    const affinity = new Map<string, number>();
    for (const l of Object.values(store.likes())) for (const t of l.topics ?? []) affinity.set(t, (affinity.get(t) ?? 0) + 1);
    for (const t of new Set(tab.pattern)) this.sources.set(t, new Source(t, index, r, tab.keep, hidden, progress, affinity, mix));
    for (const s of this.sources.values()) s.prime();
  }

  get exhausted() {
    return [...this.sources.values()].every((s) => s.done);
  }

  async next(n: number): Promise<Card[]> {
    const out: Card[] = [];
    let misses = 0;
    while (out.length < n && misses < this.tab.pattern.length) {
      const src = this.sources.get(this.tab.pattern[this.i++ % this.tab.pattern.length])!;
      if (src.done) {
        misses++;
        continue;
      }
      const c = await src.take();
      if (c) {
        out.push(c);
        misses = 0;
      } else misses++;
    }
    this.served += out.length;
    return out;
  }
}
