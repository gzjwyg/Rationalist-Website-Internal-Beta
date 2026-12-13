// Site-wide settings. Edit these before deploying.

export const SITE = {
  name: '理性文库',
  nameEn: 'Rat-webs',
  tagline: '理性主义文章、小说与播客的中文家园',
  /** Public origin, used in RSS, share cards and "copy with citation". Set `site` in astro.config.mjs. */
  url: String(import.meta.env.SITE ?? 'https://example.com').replace(/\/$/, ''),
  /** Shown on the About page. */
  contactEmail: '',
  /** ICP filing number shown in the footer, e.g. "京ICP备00000000号". Empty = hidden. */
  icp: '',
};

/** The header: the reading sections only. Everything else is one link away in the footer. */
export const NAV = [
  { href: '/library/', label: '文库' },
  { href: '/fiction/', label: '小说' },
  { href: '/podcasts/', label: '播客' },
  { href: '/guides/', label: '指南' },
  { href: '/glossary/', label: '术语' },
];

/** The footer. */
export const FOOTER_NAV = [
  { href: '/updates/', label: '最新发布' },
  { href: '/updates/features/', label: '更新日志' },
  { href: '/updates/roadmap/', label: '路线图' },
  { href: '/graph/', label: '关系图' },
  { href: '/about/', label: '关于' },
  { href: '/rss.xml', label: 'RSS' },
];

/** The ecosystem's homepage. */
export const HOME_URL = 'https://lixingzhuyi.com/';
