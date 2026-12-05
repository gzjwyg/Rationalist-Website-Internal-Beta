import { expect, it, vi } from 'vitest';
// The utilities are pure; isolate browser adapters with import-time event listeners.
vi.mock('./challenge.ts', () => ({ markChallenges: vi.fn(), readerRank: vi.fn() }));
vi.mock('./progress.ts', () => ({ refreshProgress: vi.fn() }));
import { hash, rng, shuffle } from './feed/random.ts';

it('uses a stable unsigned seed for the same reader/day key', () => {
  expect(hash('hello')).toBe(1335831723);
  expect(hash('reader:2026-11-11')).not.toBe(hash('reader:2026-11-12'));
  expect(hash('')).toBe(2166136261);
});

it('replays the same bounded random sequence for a stable seed', () => {
  const a = rng(42), b = rng(42);
  for (let i = 0; i < 100; i++) {
    const value = a();
    expect(value).toBe(b());
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
  }
});

it('shuffles a copy deterministically while preserving all cards', () => {
  const original = [1, 2, 3, 4];
  expect(shuffle(original, () => 0)).toEqual([2, 3, 4, 1]);
  expect(original).toEqual([1, 2, 3, 4]);
  expect(shuffle(original, rng(7))).toEqual(shuffle(original, rng(7)));
  expect(shuffle([], rng(7))).toEqual([]);
});
