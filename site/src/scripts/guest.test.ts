// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { FAQ } from '../lib/companion-script.ts';
import { LEVELS } from '../lib/progression.ts';
import { getMe, hasAccount, login, logout } from './account.ts';
import { lessWrongCard } from './preview.ts';
import { status } from './progress.ts';

vi.mock('../config.ts', async (original) => ({
  ...await original<typeof import('../config.ts')>(),
  SIGN_IN: false,
}));

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it('uses local progress even in a browser with a previous Library session', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  localStorage.setItem('rw:account', 'true');
  localStorage.setItem('rw:xp', JSON.stringify({ days: [], read: { article: { xp: 35 } } }));
  sessionStorage.setItem('rw:sp', JSON.stringify({ at: Date.now(), p: { xp: 900 } }));

  expect(hasAccount()).toBe(false);
  expect(await getMe(true)).toBeNull();
  expect(await status()).toMatchObject({ source: 'local', xp: 35, level: 1, me: null });
  await login('从旧页面返回');
  await logout();
  expect(fetch).not.toHaveBeenCalled();
  expect(document.querySelector('dialog')).toBeNull();
  expect(localStorage.getItem('rw:account')).toBe('true');
});

it('offers guest help, the original article and the levels attainable locally', () => {
  expect(LEVELS.some((level) => level.exam)).toBe(false);
  expect(JSON.stringify(FAQ)).not.toMatch(/登录|注册|账号|积分|衣橱/);
  const card = lessWrongCard({ kind: 'lw', href: 'https://www.lesswrong.com/posts/abc/example', host: 'lesswrong.com', slug: 'example' });
  expect(card).toContain('打开原文');
  expect(card).not.toContain('/requests/');
});
