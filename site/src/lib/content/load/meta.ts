// Loads and validates everything under content/ (and examples/ when asked).

import path from 'node:path';
import { isDifficulty } from '../difficulty.ts';
import type { Obj } from '../read.ts';
import {
  Issues,
  isObj,
  num,
  oneOf,
  people,
  readYaml,
  str,
  strList
} from '../read.ts';
import type {
  Credits,
  PieceMeta,
  RightsEntry
} from '../types.ts';
import { STATUSES } from '../types.ts';
import { SECTIONS } from '../shelves.ts';

import type { Ctx, Source } from './context.ts';

/** The skill list from api/progression.yaml (read here directly so check:content runs in Node). */
export function loadSkills(root: string, issues: Issues): { id: string; topics: string[] }[] {
  const raw = readYaml(path.join(root, 'api', 'progression.yaml'), issues);
  const list = isObj(raw) && Array.isArray(raw.skills) ? raw.skills : [];
  return list.filter(isObj).map((s) => ({ id: String(s.id), topics: Array.isArray(s.topics) ? s.topics.map(String) : [] }));
}

export function readDifficulty(raw: Obj, where: string, issues: Issues): PieceMeta['difficulty'] {
  if (raw.difficulty === undefined) return undefined;
  if (isDifficulty(raw.difficulty)) return raw.difficulty;
  issues.error(where, `difficulty 应为 1 到 5 的整数（现在是 ${JSON.stringify(raw.difficulty)}）`);
  return undefined;
}

export function readSkills(raw: Obj, where: string, ctx: Ctx): string[] | undefined {
  if (raw.skills === undefined) return undefined;
  const list = strList(raw, 'skills', where, ctx.issues);
  for (const id of list)
    if (!ctx.skills.some((s) => s.id === id))
      ctx.issues.error(where, `未知的能力 "${id}"（可用：${ctx.skills.map((s) => s.id).join('、')}，见 api/progression.yaml）`);
  return list;
}

// Rights entries with this licence may be listed and linked, never hosted in full.
const LINK_ONLY = 'link-only';

export function loadRights(sources: Source[], issues: Issues): Map<string, RightsEntry> {
  const map = new Map<string, RightsEntry>();
  for (const src of sources) {
    const p = path.join(src.base, 'rights', 'registry.yaml');
    const data = readYaml(p, issues);
    if (data === undefined || data === null) continue;
    if (!Array.isArray(data)) {
      issues.error(p, 'registry.yaml 应为条目列表');
      continue;
    }
    data.forEach((raw, i) => {
      const where = `${p}#${i + 1}`;
      if (!isObj(raw)) return issues.error(where, '条目应为对象');
      const id = str(raw, 'id', where, issues, true);
      const license = str(raw, 'license', where, issues, true);
      if (!id || !license) return;
      if (map.has(id)) issues.error(where, `重复的 rights id "${id}"`);
      map.set(id, {
        id,
        license,
        holder: str(raw, 'holder', where, issues),
        scope: strList(raw, 'scope', where, issues),
        contact: str(raw, 'contact', where, issues),
        granted: str(raw, 'granted', where, issues),
        evidence: str(raw, 'evidence', where, issues),
        notes: str(raw, 'notes', where, issues),
      });
    });
  }
  return map;
}

export function checkRights(id: string | undefined, where: string, ctx: Ctx, hosted: boolean) {
  if (!id) return;
  const r = ctx.rights.get(id);
  if (!r) return ctx.issues.error(where, `rights "${id}" 不在 rights/registry.yaml 中`);
  if (hosted && r.license === LINK_ONLY)
    ctx.issues.error(where, `rights "${id}" 是 link-only，只能在译文索引中链接，不能托管全文`);
}

export function readMeta(raw: Obj, where: string, ctx: Ctx): PieceMeta {
  const { issues } = ctx;
  return {
    title: str(raw, 'title', where, issues, true) ?? '(无标题)',
    title_en: str(raw, 'title_en', where, issues) ?? '',
    author: str(raw, 'author', where, issues),
    source_url: str(raw, 'source_url', where, issues),
    source_published: str(raw, 'source_published', where, issues),
    source_revision: str(raw, 'source_revision', where, issues),
    rights: str(raw, 'rights', where, issues, true) ?? '',
    status: oneOf(raw, 'status', STATUSES, where, issues, 'machine_draft'),
    translators: people(raw, 'translators', where, issues),
    reviewers: people(raw, 'reviewers', where, issues),
    model: str(raw, 'model', where, issues),
    glossary_version: str(raw, 'glossary_version', where, issues),
    topics: strList(raw, 'topics', where, issues),
    section: raw.section === undefined ? undefined : oneOf(raw, 'section', SECTIONS, where, issues, 'daily'),
    summary: str(raw, 'summary', where, issues),
    published: str(raw, 'published', where, issues),
    updated: str(raw, 'updated', where, issues),
    number: num(raw, 'number', where, issues),
    audio_url: str(raw, 'audio_url', where, issues),
    duration: str(raw, 'duration', where, issues),
    difficulty: readDifficulty(raw, where, issues),
    skills: readSkills(raw, where, ctx),
    credits: readCredits(raw, where, issues),
  };
}

/** Optional `credits:` of a piece that came from a translation request. All five fields or none. */
function readCredits(raw: Obj, where: string, issues: Issues): Credits | undefined {
  const c = raw.credits;
  if (c === undefined || c === null) return undefined;
  if (!isObj(c)) return void issues.error(where, '"credits" 应为对象：request、proposed_by、translated_by、backers、points');
  const at = `${where} credits`;
  const request = str(c, 'request', at, issues, true);
  const proposed_by = str(c, 'proposed_by', at, issues, true);
  const translated_by = str(c, 'translated_by', at, issues, true);
  const backers = num(c, 'backers', at, issues);
  const points = num(c, 'points', at, issues);
  if (!request || !proposed_by || !translated_by || backers === undefined || points === undefined) {
    if (backers === undefined || points === undefined) issues.error(at, '缺少 "backers" 或 "points"');
    return undefined;
  }
  return { request, proposed_by, translated_by, backers, points };
}
