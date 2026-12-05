// The changelog and roadmap, checked when the site is built (lib/updates.ts says what is allowed).
import changelog from './changelog.yaml';
import roadmap from './roadmap.yaml';
import { parseChangelog, parseRoadmap } from '../lib/updates.ts';

export const CHANGELOG = parseChangelog(changelog, 'src/data/changelog.yaml');
export const ROADMAP = parseRoadmap(roadmap, 'src/data/roadmap.yaml');
