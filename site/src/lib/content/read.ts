// Small helpers for reading files and checking fields, collecting issues
// instead of throwing so one bad file does not hide all the others.

import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { Issue, Person } from './types.ts';

export type Obj = Record<string, unknown>;

export class Issues {
  list: Issue[] = [];
  error(where: string, message: string) {
    this.list.push({ level: 'error', where, message });
  }
  warn(where: string, message: string) {
    this.list.push({ level: 'warning', where, message });
  }
  info(where: string, message: string) {
    this.list.push({ level: 'info', where, message });
  }
}

export function exists(p: string): boolean {
  return fs.existsSync(p);
}

export function readText(p: string): string | null {
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}

export function listDirs(p: string): string[] {
  if (!fs.existsSync(p)) return [];
  return fs
    .readdirSync(p, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('_'))
    .map((d) => d.name)
    .sort();
}

export function listFiles(p: string, ext: string): string[] {
  if (!fs.existsSync(p)) return [];
  return fs
    .readdirSync(p, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(ext) && !d.name.startsWith('_'))
    .map((d) => d.name)
    .sort();
}

export function readYaml(p: string, issues: Issues): unknown {
  const text = readText(p);
  if (text === null) return undefined;
  try {
    return parseYaml(text);
  } catch (e) {
    issues.error(p, `YAML 解析失败 / invalid YAML: ${(e as Error).message}`);
    return undefined;
  }
}

/** Split "---\nyaml\n---\nbody" front matter. */
export function splitFrontMatter(text: string): { data: string; body: string } | null {
  const m = text.replace(/\r\n?/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  return m ? { data: m[1], body: m[2] } : null;
}

export function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function str(o: Obj, key: string, where: string, issues: Issues, required = false): string | undefined {
  const v = o[key];
  if (v === undefined || v === null || v === '') {
    if (required) issues.error(where, `缺少字段 / missing field "${key}"`);
    return undefined;
  }
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v !== 'string') {
    issues.error(where, `字段 "${key}" 应为文本 / should be a string`);
    return undefined;
  }
  return v.trim();
}

export function num(o: Obj, key: string, where: string, issues: Issues): number | undefined {
  const v = o[key];
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) {
    issues.error(where, `字段 "${key}" 应为数字 / should be a number`);
    return undefined;
  }
  return n;
}

export function strList(o: Obj, key: string, where: string, issues: Issues): string[] {
  const v = o[key];
  if (v === undefined || v === null) return [];
  const arr = Array.isArray(v) ? v : [v];
  const out: string[] = [];
  for (const x of arr) {
    if (typeof x === 'string' || typeof x === 'number') out.push(String(x).trim());
    else issues.error(where, `字段 "${key}" 应为文本列表 / should be a list of strings`);
  }
  return out.filter(Boolean);
}

export function people(o: Obj, key: string, where: string, issues: Issues): Person[] {
  const v = o[key];
  if (v === undefined || v === null) return [];
  const arr = Array.isArray(v) ? v : [v];
  const out: Person[] = [];
  for (const x of arr) {
    if (typeof x === 'string') out.push({ name: x.trim() });
    else if (isObj(x) && typeof x.name === 'string')
      out.push({ name: x.name.trim(), url: typeof x.url === 'string' ? x.url : undefined });
    else issues.error(where, `字段 "${key}" 的条目应为名字或 {name, url}`);
  }
  return out;
}

export function oneOf<T extends string>(
  o: Obj,
  key: string,
  allowed: readonly T[],
  where: string,
  issues: Issues,
  fallback: T,
): T {
  const v = o[key];
  if (v === undefined || v === null || v === '') return fallback;
  if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T;
  issues.error(where, `字段 "${key}" 的值 "${String(v)}" 无效，可选：${allowed.join(' | ')}`);
  return fallback;
}

export const SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** Repo root: $RATWEBS_ROOT, or the nearest parent of cwd that has glossary/ and site/. */
export function findRoot(): string {
  if (process.env.RATWEBS_ROOT) return path.resolve(process.env.RATWEBS_ROOT);
  let dir = process.cwd();
  for (;;) {
    if (fs.existsSync(path.join(dir, 'glossary')) && fs.existsSync(path.join(dir, 'site'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('找不到仓库根目录（需要 glossary/ 和 site/）。可设置 RATWEBS_ROOT。');
    dir = up;
  }
}

/** Newest mtime under the given paths; used to invalidate the dev cache. */
export function newestMtime(paths: string[]): number {
  let newest = 0;
  const walk = (p: string) => {
    let st: fs.Stats;
    try {
      st = fs.statSync(p);
    } catch {
      return;
    }
    newest = Math.max(newest, st.mtimeMs);
    if (st.isDirectory()) for (const name of fs.readdirSync(p)) walk(path.join(p, name));
  };
  paths.forEach(walk);
  return newest;
}
