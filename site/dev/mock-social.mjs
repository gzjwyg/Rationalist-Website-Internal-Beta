// Mock of accounts, progression, exams and comments (api/openapi.yaml), in memory, for frontend
// development. Used by mock-api.mjs. The backend brief is docs/BACKEND.md R7–R9.
//
// Test hooks:
//   - Any Gmail or numeric QQ address; the email code is 000000. Code 111111 logs in with 250 bonus XP, so you can
//     comment and take exams straight away.
//   - Put "#pending" in a comment to get it held for moderation.

import fs from 'node:fs';
import { normalizeEmail } from '../src/lib/email.ts';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RULES = parseYaml(fs.readFileSync(path.join(ROOT, 'api/progression.yaml'), 'utf8'));

function loadExams() {
  const out = new Map();
  for (const base of [ROOT, path.join(ROOT, 'examples')]) {
    const dir = path.join(base, 'content/exams');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.yaml') && !f.startsWith('_'))) {
      const id = f.replace(/\.yaml$/, '');
      out.set(id, { id, ...parseYaml(fs.readFileSync(path.join(dir, f), 'utf8')) });
    }
  }
  return out;
}
const EXAMS = loadExams();

const id = (p) => `${p}-${crypto.randomBytes(4).toString('hex')}`;
const now = () => new Date().toISOString();
const day = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: RULES.timezone }).format(t);

// ---- accounts --------------------------------------------------------------------------------

const users = new Map(); // id → user
const byEmail = new Map();
const sessions = new Map(); // sid → user id

function newUser(email, bonus = 0) {
  const u = {
    id: id('u'),
    email,
    name: `读者${String(Math.floor(1000 + Math.random() * 9000))}`,
    joined: day(),
    checkins: new Set(),
    reads: new Map(),
    calibs: new Map(),
    drills: new Map(), // "<id>|<at>" → { id, at, score }
    server: { comment: 0, upvote: 0, report: 0, exam: 0, bonus },
    exams: new Map(), // id → { passed, best, retry_at }
  };
  users.set(u.id, u);
  return u;
}

function seedUser(name, xp, level) {
  const u = newUser(`seed-${name}`, xp);
  u.name = name;
  for (const l of RULES.levels) if (l.level <= level && l.exam) u.exams.set(l.exam, { passed: true, best: 1, retry_at: null });
  return u;
}

function cookie(req, name) {
  const m = (req.headers.cookie ?? '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}
// The shared account service's cookie (gzjwyg/shared-account); this mock plays both services.
const current = (req) => users.get(sessions.get(cookie(req, 'acct_session')) ?? '') ?? null;

// ---- progression -----------------------------------------------------------------------------

function checkinXp(days) {
  let xp = 0;
  let streak = 0;
  let prev = null;
  for (const d of [...days].sort()) {
    const t = Date.parse(d);
    streak = prev !== null && t - prev === 86400000 ? streak + 1 : 1;
    prev = t;
    xp += RULES.xp.checkin + Math.min(RULES.xp.streak_bonus_max, (streak - 1) * RULES.xp.streak_bonus);
  }
  if (prev === null || Date.parse(day()) - prev > 86400000) streak = 0;
  return { xp, streak };
}

/** The signed-in mock user with their level, for the companion mock (mock-companion.mjs). */
export function currentUser(req) {
  const u = current(req);
  return u ? { id: u.id, level: progress(u).level } : null;
}

function progress(u) {
  const c = checkinXp(u.checkins);
  const read = [...u.reads.values()].reduce((n, r) => n + r, 0);
  const calibration = [...u.calibs.values()].reduce((n, x) => n + x, 0);
  const breakdown = { checkin: c.xp, read, calibration, drill: drillXp(u), ...u.server };
  const xp = Object.values(breakdown).reduce((a, b) => a + b, 0);
  let level = 0;
  for (const l of RULES.levels) if (xp >= l.xp && (!l.exam || u.exams.get(l.exam)?.passed)) level = l.level;
  const next = RULES.levels.find((l) => l.level === level + 1);
  return { xp, level, next_level_xp: next ? next.xp : null, next_exam: next?.exam ?? null, breakdown, read: [...u.reads.keys()], checkin_days: u.checkins.size, streak: c.streak };
}

const me = (u) => {
  const p = progress(u);
  return { id: u.id, name: u.name, level: p.level, xp: p.xp, joined: u.joined, trust: u.trust ?? 1, roles: u.roles ?? [] };
};
/** The shared account service's Me: no site fields. */
const sharedMe = (u) => ({ id: u.id, name: u.name, joined: u.joined, trust: u.trust ?? 1, roles: u.roles ?? [] });

/** Drills: `drill` each, `drill_best` for beating your best graded score on that drill,
 *  `drill_daily_max` a day. Ungraded attempts neither set a best nor earn the bonus. */
function drillXp(u) {
  const x = RULES.xp;
  const best = new Map();
  const perDay = new Map();
  let total = 0;
  for (const a of [...u.drills.values()].sort((p, q) => p.at.localeCompare(q.at))) {
    const prev = best.get(a.id);
    let xp = x.drill + (!a.ungraded && prev !== undefined && a.score > prev ? x.drill_best : 0);
    if (!a.ungraded) best.set(a.id, Math.max(prev ?? 0, a.score));
    const d = new Intl.DateTimeFormat('en-CA', { timeZone: RULES.timezone }).format(Date.parse(a.at));
    xp = Math.max(0, Math.min(xp, x.drill_daily_max - (perDay.get(d) ?? 0)));
    perDay.set(d, (perDay.get(d) ?? 0) + xp);
    total += xp;
  }
  return total;
}

function applyEvents(u, events) {
  // The real backend recomputes from /data/pieces.json; the mock only caps.
  const max = RULES.xp.read.max + Math.max(...RULES.xp.read.difficulty_bonus);
  for (const e of events ?? []) {
    if (e?.type === 'checkin' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.date <= day()) u.checkins.add(e.date);
    else if (e?.type === 'read' && typeof e.key === 'string' && !u.reads.has(e.key)) u.reads.set(e.key, Math.max(0, Math.min(max, Number(e.xp) || RULES.xp.read.base)));
    else if (e?.type === 'calibration' && typeof e.conf === 'number') {
      const k = `${e.q}|${e.at}`;
      if (u.calibs.has(k)) continue;
      const brier = (1 - (e.correct ? e.conf : 100 - e.conf) / 100) ** 2;
      u.calibs.set(k, RULES.xp.calibration + (brier < 0.25 ? RULES.xp.calibration_good : 0));
    } else if (e?.type === 'drill' && typeof e.id === 'string' && typeof e.score === 'number' && !Number.isNaN(Date.parse(e.at)))
      u.drills.set(`${e.id}|${e.at}`, { id: e.id, at: e.at, score: Math.max(0, Math.min(1, e.score)), ungraded: e.ungraded === true });
  }
}

// ---- exams -----------------------------------------------------------------------------------

const attempts = new Map();

function examState(u, exam) {
  const p = progress(u);
  const rule = RULES.levels.find((l) => l.level === exam.level);
  const rec = u.exams.get(exam.id);
  const base = { id: exam.id, title: exam.title, level: exam.level, best_score: rec?.best ?? null, retry_at: rec?.retry_at ?? null, missing: null };
  if (rec?.passed) return { ...base, status: 'passed' };
  if (rec?.retry_at && Date.parse(rec.retry_at) > Date.now()) return { ...base, status: 'cooldown' };
  const missing = [];
  if (rule && p.xp < rule.xp) missing.push(`还需 ${rule.xp - p.xp} 经验`);
  if (p.level < exam.level - 1) missing.push(`需要先达到 L${exam.level - 1}`);
  const needRead = exam.requires?.read ?? 0;
  if (u.reads.size < needRead) missing.push(`还需读完 ${needRead - u.reads.size} 篇`);
  return missing.length ? { ...base, status: 'locked', missing: missing.join('，') } : { ...base, status: 'available' };
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const refUrl = (ref) => {
  if (!ref) return null;
  const [key, anchor] = ref.split('#');
  const [section, ...rest] = key.split('/');
  return `/${section}/${rest.join('/')}/${anchor ? `#${anchor}` : ''}`;
};

// ---- comments --------------------------------------------------------------------------------

const comments = []; // flat list

function seedComments() {
  const a = seedUser('林间读者', 260, 2);
  const b = seedUser('贝叶斯小队', 900, 3);
  const c = seedUser('新来的', 40, 1);
  const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const add = (piece, block, author, body, h, parent = null, votes = 0) => {
    const x = { id: id('c'), piece, block, fingerprint: null, stale: false, parent_id: parent, author: author.id, body, created: ago(h), edited: null, status: 'visible', votes: new Set(), seedVotes: votes };
    comments.push(x);
    return x;
  };
  const p = 'library/noticing-confusion';
  const t = add(p, 'p-2', a, '"困惑本身就是信息"这句话太好了。以前我总觉得困惑是自己没学好。', 30, null, 5);
  add(p, 'p-2', b, '同感。可以配合《寻找能证明你错了的例子》一起读：困惑往往就是你该去找反例的地方。', 28, t.id, 3);
  add(p, 'p-6', b, '这里的"证据的分量"就是似然比。如果两个假设下这个证据出现的概率一样，它就不提供信息。', 20, null, 7);
  add(p, null, c, '读完很有收获，求更多这类短文！', 12, null, 2);
  add(p, null, a, '建议在每篇最后加一个小练习，比如"这周记录三次你察觉到困惑的时刻"。', 6, null, 4);
  add('fiction/lighthouse/001', null, b, '开头的灯塔意象很妙。', 50, null, 1);
}
seedComments();

function view(c, u) {
  const author = users.get(c.author);
  const out = {
    id: c.id,
    piece: c.piece,
    block: c.block,
    stale: c.stale,
    parent_id: c.parent_id,
    author: { id: author.id, name: author.name, level: progress(author).level },
    body: c.status === 'deleted' ? '' : c.body,
    created: c.created,
    edited: c.edited,
    status: c.status,
    votes: c.votes.size + (c.seedVotes ?? 0),
    my_vote: u && c.votes.has(u.id) ? 1 : 0,
    mine: !!u && c.author === u.id,
  };
  if (!c.parent_id)
    out.replies = comments.filter((r) => r.parent_id === c.id && visibleTo(r, u)).map((r) => view(r, u));
  return out;
}
const visibleTo = (c, u) => c.status === 'visible' || c.status === 'deleted' || (c.status === 'pending' && u && c.author === u.id);

// ---- routing ---------------------------------------------------------------------------------

/** Returns true when the request was handled. */
export async function handleSocial(req, res, pathname, { send, apiError, readJson }) {
  const u = current(req);
  const needUser = () => (u ? false : (apiError(res, 401, 'login_required', '请先登录。'), true));
  const m = req.method;

  // ---- the shared account service (/account/*, contract 0.1.1 in gzjwyg/shared-account) ----
  if (pathname === '/account/auth/email' && m === 'POST') {
    const b = await readJson(req);
    try { normalizeEmail(b?.email ?? ''); } catch { return apiError(res, 400, 'bad_email', '请使用 Gmail 或数字账号的 QQ 邮箱。'), true; }
    console.log(`  email to ${b.email}: 000000 (mock; 111111 adds 250 XP)`);
    return send(res, 204), true;
  }
  if (pathname === '/account/auth/login' && m === 'POST') {
    const b = await readJson(req);
    let email;
    try { email = normalizeEmail(b?.email ?? ''); } catch { return apiError(res, 400, 'bad_email', '请使用 Gmail 或数字账号的 QQ 邮箱。'), true; }
    if (!['000000', '111111'].includes(b?.code)) return apiError(res, 400, 'bad_code', '验证码不对或已过期。'), true;
    let user = users.get(byEmail.get(email) ?? '');
    if (!user) {
      user = newUser(email, b.code === '111111' ? 250 : 0);
      byEmail.set(email, user.id);
    } else if (b.code === '111111' && !user.server.bonus) user.server.bonus = 250;
    const sid = crypto.randomBytes(16).toString('hex');
    sessions.set(sid, user.id);
    return send(res, 200, sharedMe(user), { 'Set-Cookie': `acct_session=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=7776000` }), true;
  }
  if (pathname === '/account/auth/logout' && m === 'POST') {
    sessions.delete(cookie(req, 'acct_session') ?? '');
    return send(res, 204, undefined, { 'Set-Cookie': 'acct_session=; Path=/; Max-Age=0' }), true;
  }
  if (pathname === '/account/me' && m === 'GET') {
    if (needUser()) return true;
    return send(res, 200, sharedMe(u)), true;
  }
  if (pathname === '/api/me') {
    if (needUser()) return true;
    if (m === 'PATCH') {
      const b = await readJson(req);
      const name = String(b?.name ?? '').trim();
      if (name.length < 2 || name.length > 20) return apiError(res, 400, 'bad_name', '名字需要 2 到 20 个字。'), true;
      u.name = name;
    }
    return send(res, 200, me(u)), true;
  }

  if (pathname === '/api/progress/sync' && m === 'POST') {
    if (needUser()) return true;
    const b = await readJson(req);
    applyEvents(u, Array.isArray(b?.events) ? b.events.slice(0, 2000) : []);
    return send(res, 200, progress(u)), true;
  }
  if (pathname === '/api/progress' && m === 'GET') {
    if (needUser()) return true;
    return send(res, 200, progress(u)), true;
  }

  if (pathname === '/api/exams' && m === 'GET') {
    if (needUser()) return true;
    return send(res, 200, [...EXAMS.values()].map((e) => examState(u, e))), true;
  }
  const ex = pathname.match(/^\/api\/exams\/([^/]+)\/(start|submit)$/);
  if (ex && m === 'POST') {
    if (needUser()) return true;
    const exam = EXAMS.get(ex[1]);
    if (!exam) return apiError(res, 404, 'not_found', '没有这项考核。'), true;
    if (ex[2] === 'start') {
      const st = examState(u, exam);
      if (st.status === 'cooldown') return apiError(res, 403, 'exam_cooldown', '还在冷却时间内，稍后再试。'), true;
      if (st.status !== 'available') return apiError(res, 403, 'exam_locked', `还不能参加：${st.missing ?? '已通过'}。`), true;
      // A reload during an attempt gets the same attempt back.
      let attempt = [...attempts.values()].find((a) => a.user === u.id && a.exam === exam.id && a.expires > Date.now());
      if (!attempt) {
        const picked = shuffle([...exam.questions]).slice(0, exam.draw ?? exam.questions.length);
        attempt = { id: id('a'), exam: exam.id, user: u.id, questions: picked.map((q) => q.id), at: Date.now(), expires: Date.now() + (exam.time_limit ?? 1800) * 1000 };
        attempts.set(attempt.id, attempt);
      }
      const byId = new Map(exam.questions.map((q) => [q.id, q]));
      return send(res, 200, {
        attempt_id: attempt.id,
        exam_id: exam.id,
        pass_ratio: exam.pass ?? 0.8,
        time_limit: exam.time_limit ?? null,
        expires_at: new Date(attempt.expires).toISOString(),
        questions: attempt.questions.map((qid) => byId.get(qid)).map((q) => ({ id: q.id, kind: q.kind, q: q.q, options: q.options })),
      }), true;
    }
    const b = await readJson(req);
    const attempt = attempts.get(b?.attempt_id);
    if (!attempt || attempt.user !== u.id || attempt.exam !== exam.id) return apiError(res, 400, 'bad_attempt', '这次考核已失效，请重新开始。'), true;
    attempts.delete(attempt.id);
    const before = progress(u).level;
    const results = attempt.questions.map((qid) => {
      const q = exam.questions.find((x) => x.id === qid);
      const given = b.answers?.[qid];
      const correct =
        q.kind === 'multi'
          ? Array.isArray(given) && [...given].sort().join() === [...q.answer].sort().join()
          : given === q.answer;
      return { id: qid, correct, explain: q.explain ?? null, ref: refUrl(q.ref) };
    });
    const score = results.filter((r) => r.correct).length / results.length;
    const passed = score >= (exam.pass ?? 0.8);
    const rec = u.exams.get(exam.id) ?? { passed: false, best: null, retry_at: null };
    rec.best = Math.max(rec.best ?? 0, score);
    if (passed) {
      rec.passed = true;
      rec.retry_at = null;
      u.server.exam += RULES.xp.exam_pass;
    } else rec.retry_at = new Date(Date.now() + 24 * 3600e3).toISOString();
    u.exams.set(exam.id, rec);
    const p = progress(u);
    return send(res, 200, { passed, score, results, level_before: before, level_after: p.level, xp: p.xp, retry_at: rec.retry_at }), true;
  }

  // Comments.
  const q = new URL(req.url, 'http://x').searchParams;
  if (pathname === '/api/comments/summary' && m === 'GET') {
    const piece = q.get('piece') ?? '';
    const list = comments.filter((c) => c.piece === piece && c.status === 'visible');
    const by_block = {};
    for (const c of list) if (c.block) by_block[c.block] = (by_block[c.block] ?? 0) + 1;
    return send(res, 200, { piece, total: list.length, page: list.filter((c) => !c.block).length, by_block }), true;
  }
  if (pathname === '/api/comments' && m === 'GET') {
    const piece = q.get('piece') ?? '';
    const block = q.get('block');
    const sort = q.get('sort') === 'top' ? 'top' : 'new';
    let top = comments.filter((c) => c.piece === piece && !c.parent_id && visibleTo(c, u));
    if (block === 'page') top = top.filter((c) => !c.block);
    else if (block === 'paragraphs') top = top.filter((c) => c.block);
    else if (block) top = top.filter((c) => c.block === block);
    const items = top.map((c) => view(c, u));
    items.sort((a, b) => (sort === 'top' ? b.votes - a.votes : 0) || b.created.localeCompare(a.created));
    // The cursor is an opaque offset here; 30 threads a page, as on the backend.
    const from = Number(q.get('cursor') ?? 0) || 0;
    const next = from + 30 < items.length ? String(from + 30) : null;
    return send(res, 200, { items: items.slice(from, from + 30), next_cursor: next }), true;
  }
  if (pathname === '/api/comments' && m === 'POST') {
    if (needUser()) return true;
    const b = await readJson(req);
    const body = String(b?.body ?? '').trim();
    if (!body || body.length > 2000) return apiError(res, 400, 'bad_comment', '评论需要 1 到 2000 字。'), true;
    const need = RULES.levels.find((l) => l.unlocks.includes('comment'))?.level ?? 1;
    if (progress(u).level < need) return send(res, 403, { error: { code: 'level_required', message: `发表评论需要达到 L${need}。`, required_level: need } }), true;
    if (b.parent_id && !comments.some((c) => c.id === b.parent_id && !c.parent_id)) return apiError(res, 400, 'bad_comment', '要回复的评论不存在。'), true;
    const c = {
      id: id('c'),
      piece: String(b.piece),
      block: b.block ?? null,
      fingerprint: b.fingerprint ?? null,
      stale: false,
      parent_id: b.parent_id ?? null,
      author: u.id,
      body,
      created: now(),
      edited: null,
      status: body.includes('#pending') ? 'pending' : 'visible',
      votes: new Set(),
    };
    comments.push(c);
    if (c.status === 'visible') u.server.comment += RULES.xp.comment;
    return send(res, 201, view(c, u)), true;
  }
  const cm = pathname.match(/^\/api\/comments\/([^/]+)(?:\/(vote|report))?$/);
  if (cm) {
    const c = comments.find((x) => x.id === cm[1]);
    if (!c) return apiError(res, 404, 'not_found', '评论不存在。'), true;
    if (needUser()) return true;
    if (cm[2] === 'vote' && m === 'POST') {
      const b = await readJson(req);
      if (b?.value === 1 && !c.votes.has(u.id)) {
        c.votes.add(u.id);
        const author = users.get(c.author);
        if (author && author !== u) author.server.upvote += RULES.xp.upvote_received;
      } else if (b?.value === 0) c.votes.delete(u.id);
      return send(res, 200, { votes: c.votes.size + (c.seedVotes ?? 0), my_vote: c.votes.has(u.id) ? 1 : 0 }), true;
    }
    if (cm[2] === 'report' && m === 'POST') {
      console.log('  comment report', c.id, JSON.stringify(await readJson(req)));
      return send(res, 204), true;
    }
    if (c.author !== u.id) return apiError(res, 403, 'forbidden', '只能修改自己的评论。'), true;
    if (m === 'PATCH') {
      const b = await readJson(req);
      c.body = String(b?.body ?? c.body).trim();
      c.edited = now();
      return send(res, 200, view(c, u)), true;
    }
    if (m === 'DELETE') {
      c.status = 'deleted';
      return send(res, 204), true;
    }
  }
  return false;
}
