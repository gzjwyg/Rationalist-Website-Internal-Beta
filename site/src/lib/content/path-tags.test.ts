import { describe, expect, it } from 'vitest';
import { validatePathMetadata } from './path-tags';

describe('G2 metadata boundary used by every page build', () => {
  it('allows untagged legacy metadata and disjoint subject/background lists', () => {
    expect(() => validatePathMetadata({})).not.toThrow();
    expect(() => validatePathMetadata({ about: ['subject'], uses: ['background'] })).not.toThrow();
  });
  it.each([
    { concepts: [] }, { about: [], uses: ['background'] }, { about: ['same'], uses: ['same'] },
    { about: ['a', 'b', 'c', 'd'] }, { about: ['a'], uses: Array.from({ length: 21 }, (_, i) => 'id-' + i) },
    { about: null }, { about: ['bad_id'] }, { about: ['duplicate', 'duplicate'] },
  ])('rejects metadata that would violate G2: %j', meta => {
    expect(() => validatePathMetadata(meta)).toThrow();
  });
});

it('the real content loader rejects a legacy metadata file before a page is built', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { loadSiteData } = await import('./load/index.ts');
  const root = await mkdtemp(join(tmpdir(), 'g2-library-build-'));
  try {
    const folder = join(root, 'content/articles/legacy'); await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'meta.yaml'), 'title: Example\nconcepts: []\n');
    await writeFile(join(folder, 'zh.md'), '示例正文');
    const data = loadSiteData({ root });
    expect(data.articles).toEqual([]);
    expect(data.issues.some(issue => issue.level === 'error' && issue.message.includes('concepts') && issue.message.includes('about'))).toBe(true);
  } finally { await rm(root, { recursive: true, force: true }); }
});
