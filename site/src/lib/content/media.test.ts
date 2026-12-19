import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { avatarFiles, avatarUrl, largerAvatar } from './media.ts';

let dir = '';
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avatars-'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const png = async (name: string, color: string) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, await sharp({ create: { width: 256, height: 256, channels: 3, background: color } }).png().toBuffer());
  return file;
};

describe('avatars', () => {
  it('gives one URL per picture, wherever the copies are', async () => {
    const a = await png('a.png', '#336699');
    const copy = path.join(dir, 'copy.png');
    fs.copyFileSync(a, copy);
    expect(avatarUrl(a)).toMatch(/^\/media\/avatars\/[0-9a-f]{16}\.160\.webp$/);
    expect(avatarUrl(copy)).toBe(avatarUrl(a));
    expect(avatarUrl(await png('b.png', '#993366'))).not.toBe(avatarUrl(a));
  });

  it('scales pictures down to WebP and publishes only the sizes in use', async () => {
    const url = avatarUrl(await png('c.png', '#669933'));
    const html = `<p class="post-head"><img src="${url}" class="avatar"></p>`;
    const big = largerAvatar(html);
    expect(big).toContain(url.replace('.160.', '.320.'));
    const files = avatarFiles();
    const name = url.split('/').pop()!;
    const small = files.find((f) => f.name === name)!;
    expect(small.type).toBe('image/webp');
    expect((await sharp(await small.render()).metadata()).width).toBe(160);
    const large = files.find((f) => f.name === name.replace('.160.', '.320.'))!;
    // Never enlarged past the original.
    expect((await sharp(await large.render()).metadata()).width).toBe(256);
    const other = avatarUrl(await png('d.png', '#999999')).split('/').pop()!;
    expect(avatarFiles().some((f) => f.name === other.replace('.160.', '.320.'))).toBe(false);
  });

  it('publishes SVG and GIF icons as they are', () => {
    const svg = path.join(dir, 'e.svg');
    fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><text>问</text></svg>');
    const url = avatarUrl(svg);
    expect(url).toMatch(/^\/media\/avatars\/[0-9a-f]{16}\.svg$/);
    expect(largerAvatar(`<img src="${url}">`)).toBe(`<img src="${url}">`);
    const f = avatarFiles().find((x) => x.name === url.split('/').pop())!;
    expect(f.type).toBe('image/svg+xml');
    expect(String(f.render())).toContain('问');
  });
});
