import { describe, expect, it } from 'vitest';
import { placeSidenotes } from './sidenote-layout.ts';

describe('sidenote placement', () => {
  it('keeps references aligned and pushes only overlapping notes down', () => {
    const notes = [{ top: 90, height: 25 }, { top: 95, height: 35 }, { top: 260, height: 20 }];
    expect(placeSidenotes(notes, 100)).toEqual([0, 39, 157]);
    expect(notes.map((n) => n.top)).toEqual([90, 95, 260]);
  });
  it('carries the unrounded floor to avoid accumulating fractional rounding errors', () => {
    expect(placeSidenotes([{ top: 10.4, height: 10.2 }, { top: 10.5, height: 10.2 }, { top: 10.6, height: 10.2 }], 0)).toEqual([7, 32, 56]);
    expect(placeSidenotes([], 100)).toEqual([]);
  });
});
