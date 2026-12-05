// Loads and validates everything under content/ (and examples/ when asked).

import path from 'node:path';
import {
  Issues,
  isObj,
  listDirs,
  readYaml
} from '../read.ts';
import { normalizeUrl } from '../rich.ts';

import type { Source } from './context.ts';

/** Pre-pass over meta.yaml / work.yaml / show.yaml for source_url, before any page is rendered. */
export function collectSourceLinks(sources: Source[]): Map<string, string> {
  const quiet = new Issues();
  const map = new Map<string, string>();
  const add = (file: string, url: string) => {
    const raw = readYaml(file, quiet);
    const src = isObj(raw) && typeof raw.source_url === 'string' ? normalizeUrl(raw.source_url) : null;
    if (src && !map.has(src)) map.set(src, url);
  };
  for (const { base } of sources) {
    const c = path.join(base, 'content');
    for (const a of listDirs(path.join(c, 'articles'))) add(path.join(c, 'articles', a, 'meta.yaml'), `/library/${a}/`);
    for (const [section, group, file] of [['fiction', 'fiction', 'work.yaml'], ['podcasts', 'podcasts', 'show.yaml']] as const) {
      for (const g of listDirs(path.join(c, section))) {
        add(path.join(c, section, g, file), `/${group}/${g}/`);
        for (const item of listDirs(path.join(c, section, g))) add(path.join(c, section, g, item, 'meta.yaml'), `/${group}/${g}/${item}/`);
      }
    }
  }
  return map;
}
