// The shared account service's companion routes, for local development (contract 0.1.1 in
// gzjwyg/shared-account): the catalogue, the reader's assistant profile, and the component's own
// files. The component is taken from a shared-account checkout next to this repository, or from
// COMPANION_DIST; without one, pages simply have no assistant.
//
// Owned items follow the real milestones: lib-bookmark at L1 … lib-medal at L4. MOCK_OWNED adds
// more (comma-separated ids), for trying the wardrobe.

import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

const here = path.dirname(new URL(import.meta.url).pathname);
const shared = path.resolve(here, '../../../shared-account');
const DIST = path.resolve(process.env.COMPANION_DIST ?? path.join(shared, 'companion/dist'));
const RULES = path.join(path.dirname(path.dirname(DIST)), 'rules/companion.yaml');
const EXTRA = (process.env.MOCK_OWNED ?? '').split(',').filter(Boolean);
const MILESTONES = ['lib-bookmark', 'lib-quill', 'lib-laurel', 'lib-medal'];
const DEFAULT = { equipped: [], napping: false, sprites_on: false, sprite: null, motion: 'system', greeted: {}, toured: {} };
const profiles = new Map();

const catalog = () => {
  const raw = fs.readFileSync(RULES, 'utf8');
  return { ...parse(raw), version: String(raw.length) };
};
const owned = (level) => [...new Set([...MILESTONES.slice(0, level), ...EXTRA])].sort();

/** Returns true when the request was handled. `user` is the signed-in mock user, with `level`. */
export async function handleCompanion(req, res, pathname, user, { send, apiError, readJson }) {
  if (pathname.startsWith('/account/companion/v1/')) {
    const file = path.join(DIST, decodeURIComponent(pathname.slice('/account/companion/v1/'.length)));
    if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file)) return apiError(res, 404, 'not_found', '没有这个文件。'), true;
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'image/webp' });
    res.end(fs.readFileSync(file));
    return true;
  }
  if (pathname === '/account/companion/catalog') {
    if (!fs.existsSync(RULES)) return apiError(res, 404, 'not_found', '没有 shared-account 检出。'), true;
    return send(res, 200, catalog()), true;
  }
  if (pathname !== '/account/companion' && pathname !== '/account/companion/profile') return false;
  if (!user) return apiError(res, 401, 'login_required', '请先登录。'), true;
  const mine = owned(user.level);
  const profile = profiles.get(user.id) ?? structuredClone(DEFAULT);
  if (req.method === 'PATCH' && pathname === '/account/companion/profile') {
    const patch = (await readJson(req)) ?? {};
    if ((patch.equipped ?? []).some((id) => !mine.includes(id))) return apiError(res, 400, 'not_owned', '你尚未拥有这个物品。'), true;
    for (const key of ['greeted', 'toured']) if (patch[key]) patch[key] = Object.fromEntries(Object.entries({ ...profile[key], ...patch[key] }).map(([k, v]) => [k, !!(profile[key][k] || v)]));
    Object.assign(profile, patch);
    profiles.set(user.id, profile);
  }
  return send(res, 200, { profile, owned: mine }), true;
}
