import type { TermMatcher } from '../markdown.ts';
import type { Issues } from '../read.ts';
import type { RightsEntry } from '../types.ts';
import type { WikiIndex } from '../wiki.ts';

export interface Source {
  base: string;
  example: boolean;
}

export interface Ctx {
  issues: Issues;
  zh: TermMatcher;
  en: TermMatcher;
  rights: Map<string, RightsEntry>;
  /** Normalized source URL → our URL, so links in one original point to our translation of another. */
  links: Map<string, string>;
  /** Glossary ids of concepts (kind: term), for the difficulty estimate. */
  concepts: Set<string>;
  /** Skills from api/progression.yaml, to map topics and check `skills:` lists. */
  skills: { id: string; topics: string[] }[];
  /** Every page's titles and blocks, for 双链 `[[…]]` (lib/content/wiki.ts). */
  wiki: WikiIndex;
}
