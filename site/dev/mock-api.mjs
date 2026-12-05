// Mock of the backend, following api/openapi.yaml. For frontend development
// only: answers are canned, but the request/response shapes, streaming (SSE),
// spoiler handling and error codes match the contract.
//
//   npm run mock                      → API on http://127.0.0.1:8787 (used by `npm run dev`)
//   node dev/mock-api.mjs --serve dist → also serves a built site, for a full local preview
//
// Accounts, progression, exams and comments: dev/mock-social.mjs (email code 000000).
//
// Test hooks: put "#429" or "#503" in a question to get that error. not_covered_reason:
// "结局" with a chapter limit → spoiler; "天气" / "股票" → out_of_scope; anything unmatched → no_evidence.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { currentUser, handleSocial } from './mock-social.mjs';
import { handleCompanion } from './mock-companion.mjs';

const PORT = Number(process.env.MOCK_PORT ?? 8787);
const serveIdx = process.argv.indexOf('--serve');
const STATIC = serveIdx > 0 ? path.resolve(process.argv[serveIdx + 1] ?? 'dist') : null;
const MODEL = { name: 'mock-model', provider: 'mock', filing: null };

const cite = (n, c) => ({
  n,
  source_type: 'other',
  title: '',
  url: null,
  local_url: null,
  chapter: null,
  author: null,
  date: null,
  quote_en: null,
  quote_zh: null,
  quote_zh_reviewed: false,
  ...c,
});

const ANSWERS = [
  {
    match: /2-4-6|正向|反例|检验|证伪/,
    answer:
      '2-4-6 测试说明的是**正向检验偏误**：人们倾向于只测试自己的假设认为"会符合"的例子 [1]。\n\n' +
      '这样的测试永远不会推翻假设。更好的做法是故意尝试假设认为"不符合"的序列，比如 6、4、2——如果实验者说"符合"，你一步就知道自己错了 [1]。',
    citations: [
      cite(1, {
        source_type: 'article',
        title: '寻找能证明你错了的例子',
        url: 'https://example.com/look-for-the-case',
        local_url: '/library/look-for-the-disconfirming-case/#p-3',
        quote_en: 'None of them could have shown the hypothesis to be false. This tendency is called positive bias.',
        quote_zh: '没有一个能证明假设是错的。这种倾向叫作正向检验偏误。',
        quote_zh_reviewed: true,
      }),
    ],
  },
  {
    match: /困惑|神秘|地图|疆域|贝叶斯/,
    answer:
      '"地图不是疆域"的意思是：你脑中对世界的信念（地图）和世界本身（疆域）是两回事 [1]。\n\n' +
      '当事情和你的预期对不上、你感到困惑时，这种困惑本身就是信息——它说明地图和疆域在某处分开了 [2]。',
    citations: [
      cite(1, {
        source_type: 'article',
        title: '察觉你的困惑',
        url: 'https://example.com/notice-your-confusion',
        local_url: '/library/noticing-confusion/#p-3',
        quote_en: 'Either way, the map is not the territory, and here the two have come apart.',
        quote_zh: '不管是哪种，地图不是疆域，而在这里两者分开了。',
        quote_zh_reviewed: true,
      }),
      cite(2, {
        source_type: 'article',
        title: '察觉你的困惑',
        url: 'https://example.com/notice-your-confusion',
        local_url: '/library/noticing-confusion/#p-2',
        quote_en: 'Confusion is not a failure of intelligence. It is information.',
        quote_zh: '困惑不代表你不够聪明，它本身就是信息。',
        quote_zh_reviewed: true,
      }),
    ],
  },
  {
    match: /对齐|alignment|AI|人工智能/i,
    answer:
      'AI 对齐难在三点 [1]：\n\n' +
      '- 目标很难写清楚，系统会找到设计者没想到的方式拿高分（奖励投机）；\n' +
      '- 正交性论题：能力强不等于目标好；\n' +
      '- 工具性趋同：几乎任何目标都会让系统倾向于获取资源、避免被关闭。',
    citations: [
      cite(1, {
        source_type: 'article',
        title: '五分钟了解 AI 对齐',
        url: 'https://example.com/alignment-in-five-minutes',
        local_url: '/library/ai-alignment-in-five-minutes/',
        quote_en: 'The first reason is that goals are hard to write down.',
        quote_zh: '第一个原因是目标很难写清楚。',
        quote_zh_reviewed: false,
      }),
    ],
  },
  {
    match: /HPMOR|值得|原著|批评|哈利/i,
    answer:
      '（模拟回答）英文读者对 HPMOR 的评价两极分化：喜欢的人认为它把科学思维写得生动有趣 [1]，' +
      '批评者则常说主角哈利早期过于傲慢 [2]。\n\n真实后端会在这里引用书评和 Reddit 讨论的原文。',
    citations: [
      cite(1, {
        source_type: 'review',
        title: '示例书评（模拟数据）',
        url: 'https://example.com/review-1',
        author: 'example_reader',
        quote_en: 'It made me want to run experiments on everything.',
        quote_zh: '它让我想对一切都做实验。',
      }),
      cite(2, {
        source_type: 'reddit',
        title: 'r/HPMOR 示例讨论（模拟数据）',
        url: 'https://example.com/reddit-thread',
        quote_en: 'Early Harry is insufferable, but that is kind of the point.',
        quote_zh: '前期的哈利让人受不了，但这某种程度上正是作者的用意。',
      }),
    ],
  },
];

const ENDING = /结局|最后|ending|结尾|谁死|真相/i;
// Questions the site's material is not about at all (for testing out_of_scope).
const OFF_TOPIC = /天气|股票|彩票|菜谱|weather|stock/i;

function answerFor(req) {
  const { question, context, spoiler } = req;
  if (OFF_TOPIC.test(question)) {
    return {
      covered: false,
      not_covered_reason: 'out_of_scope',
      answer: '（模拟回答）这个问题超出了本站资料的范围。本站能回答的是理性主义文章、HPMOR 和相关讨论。',
      citations: [],
    };
  }
  if (spoiler && spoiler.max_chapter !== null && ENDING.test(question)) {
    return {
      covered: false,
      not_covered_reason: 'spoiler',
      answer:
        `这个问题涉及你还没读到的剧情（你设置的进度是第 ${spoiler.max_chapter} 章）。` +
        '为了不剧透，我先不回答。读到后面，或者把进度改成"已读完"再问吧。',
      citations: [],
    };
  }
  if (context) {
    return {
      covered: true,
      answer:
        `（模拟回答）你问的是《${context.title}》中的这一段 [1]。\n\n` +
        '真实后端会结合这段原文、上下文和相关资料来回答你的问题。',
      citations: [
        cite(1, {
          source_type: context.url.startsWith('/fiction/') ? 'other' : 'article',
          title: context.title,
          local_url: context.url,
          quote_en: context.text_en || null,
          quote_zh: context.text_zh || null,
          quote_zh_reviewed: true,
        }),
      ],
    };
  }
  const hit = ANSWERS.find((a) => a.match.test(question));
  if (hit) return { covered: true, answer: hit.answer, citations: hit.citations };
  return {
    covered: false,
    not_covered_reason: 'no_evidence',
    answer: '（模拟回答）现有资料里没有找到能回答这个问题的内容。可以换个说法，或者看看文库和常见问题。',
    citations: [],
  };
}

// ---- HTTP plumbing -------------------------------------------------------------

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
};
// `extra`: fields the contract adds to some errors (required_level, request_id, max_pledge).
const apiError = (res, status, code, message, headers, extra) => send(res, status, { error: { code, message, ...extra } }, headers);

function readJson(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || 'null'));
      } catch {
        resolve(undefined);
      }
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function handleAsk(req, res) {
  const body = await readJson(req);
  if (!body || typeof body.question !== 'string' || !body.question.trim() || body.question.length > 1000)
    return apiError(res, 400, 'invalid_question', '问题不能为空，且不超过 1000 字。');
  if (!['hpmor', 'library', 'all'].includes(body.scope)) return apiError(res, 400, 'invalid_scope', 'scope 无效。');
  if (body.question.includes('#429')) return apiError(res, 429, 'rate_limited', '提问太频繁。', { 'Retry-After': '30' });
  if (body.question.includes('#503')) return apiError(res, 503, 'unavailable', '服务暂时不可用。');

  const id = `mock-${Date.now().toString(36)}`;
  const a = answerFor(body);
  const full = { answer_id: id, ...a, model: MODEL, ai_generated: true, spoiler_applied: body.spoiler ?? null };

  const wantsStream = body.stream && (req.headers.accept ?? '').includes('text/event-stream');
  if (!wantsStream) return send(res, 200, full);

  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const ev = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  ev('meta', { answer_id: id, model: MODEL });
  await sleep(400);
  const chunks = full.answer.match(/[\s\S]{1,6}/g) ?? [];
  for (const text of chunks) {
    ev('delta', { text });
    await sleep(25);
  }
  ev('citations', { citations: full.citations });
  ev('done', { covered: full.covered, not_covered_reason: full.not_covered_reason ?? null, spoiler_applied: full.spoiler_applied });
  res.end();
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.xml': 'application/xml; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.wasm': 'application/wasm',
};

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  let file = path.join(STATIC, decodeURIComponent(url.pathname));
  if (!file.startsWith(STATIC)) return send(res, 403, { error: { code: 'forbidden', message: '' } });
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) file = path.join(STATIC, '404.html');
  const type = MIME[path.extname(file)] ?? 'application/octet-stream';
  const data = fs.readFileSync(file);
  // Range support so <audio> can seek.
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = Number(range[1] || 0);
    const end = range[2] ? Number(range[2]) : data.length - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Accept-Ranges': 'bytes' });
    return res.end(data.subarray(start, end + 1));
  }
  res.writeHead(file.endsWith('404.html') && !url.pathname.endsWith('404.html') ? 404 : 200, { 'Content-Type': type, 'Accept-Ranges': 'bytes' });
  res.end(data);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return send(res, 204);
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname.startsWith('/api/')) console.log(new Date().toISOString().slice(11, 19), req.method, pathname);

  if (pathname === '/api/health' && req.method === 'GET')
    return send(res, 200, { status: 'ok', model: MODEL, index_updated_at: new Date().toISOString(), sources: { mock: 4 }, mock: true });
  if (pathname === '/api/ask' && req.method === 'POST') return handleAsk(req, res);
  const fb = pathname.match(/^\/api\/answers\/([^/]+)\/feedback$/);
  if (fb && req.method === 'POST') {
    console.log('  answer feedback', fb[1], JSON.stringify(await readJson(req)));
    return send(res, 204);
  }
  if (pathname === '/api/feedback' && req.method === 'POST') {
    const body = await readJson(req);
    if (!body || !body.message) return apiError(res, 400, 'invalid_feedback', '请填写说明。');
    console.log('  page feedback', JSON.stringify(body));
    return send(res, 201, { id: `fb-${Date.now().toString(36)}` });
  }
  // The Library forwards its public widget assets and profile routes to the account service.
  const companionPath = pathname.replace(/^\/api\/companion(?=\/|$)/, '/account/companion');
  if (companionPath.startsWith('/account/companion') && (await handleCompanion(req, res, companionPath, currentUser(req), { send, apiError, readJson }))) return;
  if ((pathname.startsWith('/api/') || pathname.startsWith('/account/')) && (await handleSocial(req, res, pathname, { send, apiError, readJson }))) return;
  if (pathname.startsWith('/api/') || pathname.startsWith('/account/')) return apiError(res, 404, 'not_found', '没有这个接口。');
  if (STATIC) return serveStatic(req, res);
  apiError(res, 404, 'not_found', 'Mock API only. Use --serve dist to serve a built site.');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Mock Ask API on http://127.0.0.1:${PORT}/api${STATIC ? ` · serving ${STATIC}` : ''}`);
});
