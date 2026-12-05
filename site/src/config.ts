// Site-wide settings. Edit these before deploying.

// Set to true and rebuild when the shared sign-in service opens to readers.
export const SIGN_IN = false;

export const SITE = {
  name: '理性文库',
  nameEn: 'Rat-webs',
  tagline: '理性主义文章、小说与播客的中文家园',
  /** Public origin, used in RSS, share cards and "copy with citation". Set `site` in astro.config.mjs. */
  url: String(import.meta.env.SITE ?? 'https://example.com').replace(/\/$/, ''),
  /** Shown on the About page and used as the feedback fallback. */
  contactEmail: '',
  /** ICP filing number shown in the footer, e.g. "京ICP备00000000号". Empty = hidden. */
  icp: '',
  /** Optional external form used when the feedback API is unavailable. */
  feedbackFallbackUrl: '',
};

export const NAV = [
  { href: '/library/', label: '文库' },
  { href: '/fiction/', label: '小说' },
  { href: '/podcasts/', label: '播客' },
  { href: '/ask/', label: '问答' },
  { href: '/train/', label: '训练场' },
  { href: '/guides/', label: '阅读指南' },
  { href: '/directory/', label: '译文索引' },
  { href: '/glossary/', label: '术语表' },
];

export interface AskWork {
  key: string;
  title: string;
  chapters: number;
}

export interface Suggestion {
  q: string;
  scope: 'hpmor' | 'library' | 'all';
  /** Only show once the reader has read at least this chapter. */
  minChapter?: number;
}

export const ASK = {
  /**
   * Base URL of the Ask backend (see api/openapi.yaml). Same origin by default.
   * Override at build time with PUBLIC_ASK_API, e.g. https://api.example.com/api
   */
  apiBase: (import.meta.env.PUBLIC_ASK_API as string | undefined) ?? '/api',
  /**
   * Works the Ask index covers, for the "I have read up to chapter N" control.
   * Independent of what the site has translated: the backend indexes the
   * English originals.
   */
  works: [{ key: 'hpmor', title: '哈利·波特与理性之道', chapters: 122 }] as AskWork[],
  scopes: [
    { key: 'hpmor', label: 'HPMOR' },
    { key: 'library', label: '文库' },
    { key: 'all', label: '全部' },
  ] as const,
  suggestions: [
    { q: 'HPMOR 值得读吗？它和原著有什么不同？', scope: 'hpmor' },
    { q: '英文读者对 HPMOR 最常见的批评是什么？', scope: 'hpmor' },
    { q: '读完 HPMOR 之后应该读什么？', scope: 'hpmor' },
    { q: '第 8 章的 2-4-6 测试想说明什么？', scope: 'hpmor', minChapter: 8 },
    { q: '"地图不是疆域"是什么意思？', scope: 'library' },
    { q: '什么是贝叶斯更新？能举个日常的例子吗？', scope: 'library' },
    { q: 'AI 对齐问题到底难在哪里？', scope: 'library' },
  ] as Suggestion[],
  /** Keep this many previous turns as context for follow-up questions. */
  historyTurns: 6,
};

/** The ecosystem's homepage and Nobody's address (gzjwyg/shared-account docs/IDENTITY-V2.md § 1). */
export const HOME_URL = 'https://lixingzhuyi.com/';
const FORUM_ORIGIN = 'https://forum.lixingzhuyi.com';

/**
 * Nobody, the community site that shares this site's account (gzjwyg/Nobody). Since Phase 1 its
 * season points are the one community point system, and translation requests are its Library
 * projects (gzjwyg/shared-account docs/PHASE1.md). PUBLIC_NOBODY_URL overrides the address at
 * build time; on this computer (development) it is Nobody's dev server; everywhere else, and
 * while the pages are built, it is https://forum.lixingzhuyi.com.
 */
export function nobodyUrl(path = '/'): string {
  if (!SIGN_IN) throw new Error('The forum is closed.');
  const configured = import.meta.env.PUBLIC_NOBODY_URL as string | undefined;
  if (configured) return configured.replace(/\/$/, '') + path;
  if (typeof location !== 'undefined' && ['127.0.0.1', 'localhost'].includes(location.hostname)) {
    return `http://127.0.0.1:5173${path}`;
  }
  return FORUM_ORIGIN + path;
}
