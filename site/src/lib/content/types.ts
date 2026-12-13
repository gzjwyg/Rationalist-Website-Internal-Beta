// Shared types for everything the site reads from content/, glossary/ and rights/.
// The on-disk format is documented in docs/CONTENT_FORMAT.md; keep the two in sync.

import type { Difficulty, DifficultyInfo } from './difficulty.ts';
import type { PieceKind } from './kinds.ts';
import type { Section, WorkLength } from './shelves.ts';

export type Status = 'machine_draft' | 'reviewed' | 'polished' | 'unverified';
export const STATUSES: readonly Status[] = ['machine_draft', 'reviewed', 'polished', 'unverified'];

export interface Person {
  name: string;
  url?: string;
}

/** `credits:` in meta.yaml, filled in by the team from the server's request record when a
 *  translation request is published (docs/BACKEND.md R10). */
export interface Credits {
  request: string;
  proposed_by: string;
  translated_by: string;
  backers: number;
  points: number;
}

/** Fields shared by every translated piece (article, chapter, episode). */
export interface PieceMeta {
  title: string;
  title_en: string;
  author?: string;
  source_url?: string;
  source_published?: string;
  source_revision?: string;
  rights: string;
  status: Status;
  translators: Person[];
  reviewers: Person[];
  model?: string;
  glossary_version?: string;
  topics: string[];
  /** Articles: AI 相关 or 日常 (shelves.ts). Set from the topics when meta.yaml leaves it out. */
  section?: Section;
  summary?: string;
  published?: string;
  updated?: string;
  // chapters
  number?: number;
  // episodes
  audio_url?: string;
  duration?: string;
  /** A piece that came from a translation request: who proposed, translated and backed it. */
  credits?: Credits;
  /** Editor-set difficulty 1–5 (otherwise estimated) and skills (otherwise from topics). */
  difficulty?: Difficulty;
  skills?: string[];
}

export interface Block {
  /** Anchor id, e.g. "p-12". Shared with the backend for citations (local_url). */
  id: string;
  /** 1-based position in the piece. */
  n: number;
  /** Fingerprint of the block's text (docs/CONTENT_FORMAT.md#block-fingerprints); anchors comments. */
  fp: string;
  zhHtml: string | null;
  enHtml: string | null;
  /** Plain text, used for "copy", share cards and "ask about this paragraph". */
  zhText: string;
  enText: string;
  /** Podcast transcripts: start time in seconds. */
  start?: number;
  /** A footnote definition block (`[^label]: …`): shown in the notes section, not in the text. */
  fn?: { label: string; n: number };
  /** Both languages are a figure: in the bilingual view the image is shown once. */
  fig?: boolean;
  /** Heading level (2–4) when the block is a section heading; feeds the table of contents. */
  heading?: number;
  /** Opens a post in forum-style fiction (Glowfic threads such as Planecrash), parsed by
   *  lib/content/post.ts, e.g. `![凯尔瑟姆](img/a1.jpg) **凯尔瑟姆** · 守序而混乱`. `narration`: the
   *  author writes without a character (hint 旁白). `empty`: the post has no text, only the icon,
   *  whose expression is the whole post. */
  post?: { narration?: true; empty?: true };
}

export interface TocEntry {
  n: number;
  level: number;
  zh: string;
  en: string;
}

export interface Note {
  block: number;
  kind: 'concept' | 'translator';
  title?: string;
  html: string;
  links: { title: string; href: string }[];
}

export interface Piece {
  kind: PieceKind;
  /** Stable key, e.g. "library/map-and-territory" or "fiction/hpmor/008". */
  key: string;
  url: string;
  dir: string;
  meta: PieceMeta;
  blocks: Block[];
  notes: Note[];
  /** Glossary ids that appear on this page (for the term popover data). */
  terms: string[];
  /** Glossary id → the paragraph (1-based) where the term is first marked. */
  termAt: Record<string, number>;
  /** Approximate count of Chinese characters, for reading time. */
  zhChars: number;
  /** Section headings, when there are enough of them for a table of contents. */
  toc: TocEntry[];
  /** The page needs the KaTeX stylesheet. */
  hasMath: boolean;
  /** Image files in the piece's img/ folder, relative to it; published under /media/<key>/. */
  images: string[];
  /** Difficulty 1–5 and how it was set (docs/PROGRESSION.md#difficulty). */
  difficulty: DifficultyInfo;
  /** Skill ids this piece trains (api/progression.yaml `skills`). */
  skills: string[];
  example: boolean;
}

export interface WorkMeta {
  title: string;
  title_en: string;
  author?: string;
  source_url?: string;
  rights: string;
  description?: string;
  status: 'ongoing' | 'complete';
  /** 短篇, 中篇 or 长篇, by the length of the whole original (shelves.ts). */
  length: WorkLength;
  /** Key used for "read up to chapter N" and the Ask spoiler filter. */
  spoiler_key?: string;
  topics: string[];
  /** Apply to every chapter that does not set its own. */
  difficulty?: Difficulty;
  skills?: string[];
}

export interface Work {
  slug: string;
  url: string;
  meta: WorkMeta;
  chapters: Piece[];
  example: boolean;
}

export interface ShowMeta {
  title: string;
  title_en: string;
  hosts: string[];
  source_url?: string;
  rights: string;
  description?: string;
}

export interface Show {
  slug: string;
  url: string;
  meta: ShowMeta;
  episodes: Piece[];
  example: boolean;
}

export interface GuideItem {
  ref: string;
  note?: string;
  // resolved
  title: string;
  url: string;
  external: boolean;
  kindLabel: string;
  pieceKey?: string;
}

export interface Guide {
  slug: string;
  url: string;
  title: string;
  motivation: string;
  summary?: string;
  order: number;
  items: GuideItem[];
  /** A drill taken before and after the guide (前测 / 后测; docs/PROGRESSION.md#guides-as-quests). */
  drill?: string;
  example: boolean;
}

export interface DirectoryEntry {
  id: string;
  title: string;
  title_en?: string;
  author?: string;
  translator?: string;
  platform: string;
  url: string;
  source_url?: string;
  kind: 'article' | 'fiction' | 'podcast' | 'book' | 'video' | 'other';
  coverage?: string;
  status: 'complete' | 'ongoing' | 'partial' | 'stalled';
  note?: string;
  added?: string;
  example: boolean;
}

export interface FaqCitation {
  title: string;
  url?: string;
  local_url?: string;
  chapter?: number;
  quote_en?: string;
  quote_zh?: string;
}

export interface Faq {
  slug: string;
  url: string;
  question: string;
  scope: 'hpmor' | 'library' | 'all';
  work?: string;
  max_chapter?: number;
  citations: FaqCitation[];
  reviewed_by: string[];
  date?: string;
  html: string;
  example: boolean;
}

export type TermKind = 'term' | 'name' | 'title';

export interface Term {
  id: string;
  en: string;
  en_variants: string[];
  zh: string;
  /** Acceptable alternates (short forms etc.). */
  zh_variants: string[];
  /** Other translators' renderings we do not use; matched for search, flagged in checks. */
  zh_avoid: string[];
  kind: TermKind;
  domain?: string;
  note?: string;
  status: 'proposed' | 'approved';
  source?: string;
  see_also: string[];
  /** Whether to mark it in reading pages. Names default to false. */
  highlight: boolean;
  /** If present, only these exact Chinese forms can trigger an automatic popover. */
  highlight_zh?: string[];
  file: string;
}

export interface RightsEntry {
  id: string;
  holder?: string;
  license: string;
  scope: string[];
  contact?: string;
  granted?: string;
  evidence?: string;
  notes?: string;
}

export interface Issue {
  level: 'error' | 'warning' | 'info';
  where: string;
  message: string;
}

/** An exam as the site shows it: no questions, no answers (the backend grades). */
export interface Exam {
  id: string;
  url: string;
  title: string;
  summary?: string;
  /** Passing promotes to this level. */
  level: number;
  requires: { read?: number };
  pass: number;
  draw: number;
  time_limit?: number;
  /** Questions in the pool. */
  count: number;
  /** Pages the questions refer to, for "what to read before the exam". */
  readings: { title: string; url: string }[];
  /** Skills whose 实测 the result counts towards (api/progression.yaml). */
  skills: string[];
  example: boolean;
}

export type DrillKind = 'single' | 'multi' | 'truefalse' | 'probability' | 'interval' | 'reflect';
export const DRILL_KINDS: readonly DrillKind[] = ['single', 'multi', 'truefalse', 'probability', 'interval', 'reflect'];

/** A practice question (训练场). Unlike exams, drills are graded in the browser, so answers ship. */
export interface DrillQuestion {
  id: string;
  kind: DrillKind;
  q: string;
  /** single / multi. */
  options?: string[];
  /** single: option index; multi: indices; truefalse and probability: whether the statement is
   *  true; interval: the true number. Absent for reflect. */
  answer?: number | number[] | boolean;
  /** interval: unit shown after the inputs, e.g. 米. */
  unit?: string;
  /** reflect: what a good answer covers, shown for self-rating. */
  rubric?: string[];
  explain?: string;
  /** Where the site explains it (resolved from `ref: <piece key>#p-N`). */
  ref?: { url: string; title: string };
}

export interface Drill {
  id: string;
  url: string;
  title: string;
  summary?: string;
  skills: string[];
  difficulty?: Difficulty;
  /** Questions per attempt, drawn from the pool (default: all). */
  draw: number;
  questions: DrillQuestion[];
  example: boolean;
}

export interface SiteData {
  articles: Piece[];
  works: Work[];
  shows: Show[];
  guides: Guide[];
  directory: DirectoryEntry[];
  faqs: Faq[];
  glossary: Term[];
  glossaryById: Map<string, Term>;
  rights: Map<string, RightsEntry>;
  /** Every piece by key, including chapters and episodes. */
  pieces: Map<string, Piece>;
  exams: Exam[];
  drills: Drill[];
  /** Page URL → the places that link to it (lib/content/backlinks.ts). */
  backlinks: Map<string, Backlink[]>;
  issues: Issue[];
}

/** One place that links to a page: a paragraph of another piece, or a reading guide. */
export interface Backlink {
  from: { url: string; title: string; kind: PieceKind | 'guide'; group?: string };
  /** The paragraph on the linking page (its #p-N), when the link is in the text. */
  n?: number;
  /** The paragraph of this page that the link points at. */
  to?: number;
  /** The words around the link and the link's own words, as plain text. */
  before: string;
  text: string;
  after: string;
  /** The link quotes a paragraph of this page in place (`![[…]]`). */
  embed?: boolean;
}
