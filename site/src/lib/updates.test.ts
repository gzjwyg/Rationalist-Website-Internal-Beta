import { describe, expect, it } from 'vitest';
import type { Piece, Show, Work } from './content/types.ts';
import { byDay, byMonth, byStage, chapterRange, contentUpdates, dayLabel, latestFeed, latestPieces, monthLabel, parseChangelog, parseRoadmap } from './updates.ts';
import { CHANGELOG, ROADMAP } from '../data/updates.ts';

const piece = (key: string, kind: Piece['kind'], meta: Partial<Piece['meta']>) =>
  ({ key, kind, url: `/${key}/`, meta: { title: key, title_en: '', status: 'reviewed', translators: [], reviewers: [], topics: [], rights: 'x', ...meta } }) as Piece;

function site(pieces: Piece[], works: Work[] = [], shows: Show[] = []) {
  return { pieces: new Map(pieces.map((p) => [p.key, p])), works, shows };
}

describe('content updates', () => {
  const a = piece('library/a', 'article', { published: '2026-10-01', updated: '2026-11-20' });
  const b = piece('library/b', 'article', { published: '2026-10-05' });
  const c1 = piece('fiction/w/001', 'chapter', { number: 1, published: '2026-10-03' });
  const c3 = piece('fiction/w/003', 'chapter', { number: 3, published: '2026-10-03' });
  const c2 = piece('fiction/w/002', 'chapter', { number: 2, published: '2026-10-03' });
  const c4 = piece('fiction/w/004', 'chapter', { number: 4, published: '2026-10-08' });
  const e = piece('podcasts/s/1', 'episode', { published: '2026-10-05' });
  const undated = piece('library/u', 'article', {});
  const work = { slug: 'w', url: '/fiction/w/', meta: { title: '作品' }, chapters: [c1, c2, c3, c4] } as unknown as Work;
  const show = { slug: 's', url: '/podcasts/s/', meta: { title: '节目' }, episodes: [e] } as unknown as Show;
  const list = contentUpdates(site([a, b, c3, c1, c2, c4, e, undated], [work], [show]));

  it('lists new and revised pieces newest first, and leaves out undated ones', () => {
    expect(list.map((u) => [u.date, u.type, u.url])).toEqual([
      ['2026-11-20', 'updated', '/library/a/'],
      ['2026-10-08', 'new', '/fiction/w/004/'],
      ['2026-10-05', 'new', '/library/b/'],
      ['2026-10-05', 'new', '/podcasts/s/1/'],
      ['2026-10-03', 'new', '/fiction/w/001/'],
      ['2026-10-01', 'new', '/library/a/'],
    ]);
  });

  it('groups all content kinds on the same calendar day', () => {
    const rows = byDay(list);
    expect(rows.map(r => r.date)).toEqual(['2026-11-20','2026-10-08','2026-10-05','2026-10-03','2026-10-01']);
    expect(rows[2].items.map(item => item.kind)).toEqual(['article','episode']);
  });

  it('folds a day of chapters into one entry that links to the first and names its work', () => {
    const day = list.find((u) => u.date === '2026-10-03')!;
    expect(day).toMatchObject({ kind: 'chapter', group: '作品', chapters: [1, 2, 3], url: '/fiction/w/001/' });
    expect(list.find((u) => u.kind === 'episode')?.group).toBe('节目');
  });

  it('does not count an update on the day of publication twice', () => {
    const same = piece('library/s', 'article', { published: '2026-10-01', updated: '2026-10-01' });
    expect(contentUpdates(site([same])).map((u) => u.type)).toEqual(['new']);
  });

  it('picks the newest pieces of every kind for the home page', () => {
    expect(latestPieces(site([a, b, c1, e, undated]), 3).map((p) => p.key)).toEqual(['library/b', 'podcasts/s/1', 'fiction/w/001']);
  });

  it('folds back-to-back chapters of one work into one home card, counting cards not pieces', () => {
    const feed = latestFeed(site([a, b, c3, c1, c2, c4, e, undated], [work], [show]), 3);
    const shape = feed.map((f) => ('piece' in f ? f.piece.key : `${f.series.title}:${f.pieces.map((p) => p.meta.number).join(',')}`));
    // 10-08 chapter 4, then 10-05 e (its show 「节目」 sorts before 「library/b」) and b, then the 10-03
    // chapters. Chapter 4 is not next to them, so it stays on its own card; n = 3 stops before them.
    expect(shape).toEqual(['fiction/w/004', 'podcasts/s/1', 'library/b']);
    const all = latestFeed(site([a, b, c3, c1, c2, c4, e], [work], [show]), 10);
    expect(all.map((f) => ('piece' in f ? f.piece.key : f.pieces.map((p) => p.meta.number).join(',')))).toEqual([
      'fiction/w/004', 'podcasts/s/1', 'library/b', '1,2,3', 'library/a',
    ]);
  });

  it('keeps a run of chapters together across days when nothing came out in between', () => {
    const c5 = piece('fiction/w/005', 'chapter', { number: 5, published: '2026-10-09' });
    const work2 = { slug: 'w', url: '/fiction/w/', meta: { title: '作品' }, chapters: [c4, c5] } as unknown as Work;
    const feed = latestFeed(site([c4, c5, b], [work2]), 5);
    expect(feed).toHaveLength(2);
    expect(feed[0]).toMatchObject({ series: { title: '作品', url: '/fiction/w/' }, kind: 'chapter' });
    expect('series' in feed[0] && feed[0].pieces.map((p) => p.meta.number)).toEqual([4, 5]);
  });

  it('groups dated entries by month and labels the months', () => {
    expect(byMonth(list).map((g) => [g.month, g.items.length])).toEqual([['2026-11', 1], ['2026-10', 5]]);
    expect(monthLabel('2026-03')).toBe('2026 年 3 月');
    expect(dayLabel('2026-03-09')).toBe('3月9日');
  });

  it('names a run of chapters compactly', () => {
    expect(chapterRange([4])).toBe('第 4 章');
    expect(chapterRange([3, 1, 2, 5, 7, 8])).toBe('第 1–3、5、7–8 章');
  });

  it('folds the pages of one split chapter into one range', () => {
    expect(chapterRange([1.3, 1.1, 1.2, 1.4])).toBe('第 1.1–1.4 节');
  });
});

describe('changelog', () => {
  const ok = { date: '2026-12-05', id: 'a-release', title: '标题', changes: [{ type: 'new', text: '内容' }] };

  it('accepts dates written as dates or as strings', () => {
    expect(parseChangelog([{ ...ok, date: new Date('2026-12-05T00:00:00Z') }])[0].date).toBe('2026-12-05');
    expect(parseChangelog([ok])[0]).toEqual(ok);
  });

  it.each([
    [[{ ...ok, date: '12/05' }], /date/],
    [[{ ...ok, id: 'Bad ID' }], /id/],
    [[ok, ok], /重复/],
    [[{ ...ok, changes: [] }], /changes/],
    [[{ ...ok, changes: [{ type: 'added', text: 'x' }] }], /type/],
    [[{ ...ok, extra: 1 }], /未知字段/],
    [[{ ...ok, id: 'older', date: '2026-01-01' }, ok], /从新到旧/],
    [{}, /列表/],
  ])('refuses a malformed changelog %#', (raw, message) => {
    expect(() => parseChangelog(raw)).toThrow(message);
  });
});

describe('roadmap', () => {
  const item = { id: 'x', title: '事项', stage: 'now', track: 'feature', area: '阅读', summary: '说明' };

  it('keeps file order within each stage', () => {
    const r = parseRoadmap({ updated: '2026-12-05', items: [item, { ...item, id: 'y', stage: 'later' }, { ...item, id: 'z' }] });
    expect(Object.fromEntries(Object.entries(byStage(r.items)).map(([k, v]) => [k, v.map((i) => i.id)]))).toEqual({ now: ['x', 'z'], next: [], later: ['y'] });
  });

  it.each([
    [{ items: [] }, /updated/],
    [{ updated: '2026-12-05', items: [{ ...item, stage: 'soon' }] }, /stage/],
    [{ updated: '2026-12-05', items: [{ ...item, track: undefined }] }, /track/],
    [{ updated: '2026-12-05', items: [{ ...item, track: 'docs' }] }, /track/],
    [{ updated: '2026-12-05', items: [{ ...item, summary: ' ' }] }, /summary/],
    [{ updated: '2026-12-05', items: [item, item] }, /重复/],
  ])('refuses a malformed roadmap %#', (raw, message) => {
    expect(() => parseRoadmap(raw)).toThrow(message);
  });
});

describe('the site’s own changelog and roadmap', () => {
  it('parse, and every roadmap stage has something in it', () => {
    expect(CHANGELOG.length).toBeGreaterThan(0);
    const stages = byStage(ROADMAP.items);
    expect(stages.now.length && stages.next.length && stages.later.length).toBeTruthy();
  });

  it('plan both features and content', () => {
    expect(new Set(ROADMAP.items.map((i) => i.track))).toEqual(new Set(['feature', 'content']));
  });
});
