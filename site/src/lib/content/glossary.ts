// glossary/*.yaml: the single shared termbase. The proofreading workflow, the
// site (term popovers, consistency checks) and the backend (query rewriting,
// answer wording) all read these files.

import path from 'node:path';
import type { Term, TermKind } from './types.ts';
import { Issues, isObj, listFiles, oneOf, readYaml, str, strList, SLUG } from './read.ts';

const KINDS: readonly TermKind[] = ['term', 'name', 'title'];

export function loadGlossary(root: string, issues: Issues): Term[] {
  const dir = path.join(root, 'glossary');
  const terms: Term[] = [];
  const ids = new Set<string>();
  const policy = path.join(dir, 'mentions.json');
  const mentions = readYaml(policy, issues);
  if (mentions !== undefined && !isObj(mentions)) issues.error(policy, '应为术语 ID 到中文触发词列表的映射');

  for (const file of listFiles(dir, '.yaml')) {
    const p = path.join(dir, file);
    const data = readYaml(p, issues);
    if (data === undefined || data === null) continue;
    const list = isObj(data) && Array.isArray(data.terms) ? data.terms : data;
    if (!Array.isArray(list)) {
      issues.error(p, '术语表文件应为条目列表，或带 terms: 列表的对象');
      continue;
    }
    list.forEach((raw, i) => {
      const where = `${p}#${i + 1}`;
      if (!isObj(raw)) return issues.error(where, '条目应为对象');
      const id = str(raw, 'id', where, issues, true);
      const en = str(raw, 'en', where, issues, true);
      const zh = str(raw, 'zh', where, issues, true);
      if (!id || !en || !zh) return;
      if (!SLUG.test(id)) issues.error(where, `id "${id}" 只能用小写字母、数字和连字符`);
      if (ids.has(id)) issues.error(where, `重复的 id "${id}"`);
      ids.add(id);
      const kind = oneOf(raw, 'kind', KINDS, where, issues, 'term');
      const forms = isObj(mentions) ? mentions[id] : undefined;
      if (forms !== undefined && (!Array.isArray(forms) || forms.some(f => typeof f !== 'string' || !f.trim()))) {
        issues.error(policy, id + ' 的触发词应是非空字符串组成的列表，可用空列表关闭自动提示');
      }
      terms.push({
        id,
        en,
        en_variants: strList(raw, 'en_variants', where, issues),
        zh,
        zh_variants: strList(raw, 'zh_variants', where, issues),
        zh_avoid: strList(raw, 'zh_avoid', where, issues),
        kind,
        domain: str(raw, 'domain', where, issues),
        note: str(raw, 'note', where, issues),
        status: oneOf(raw, 'status', ['proposed', 'approved'] as const, where, issues, 'proposed'),
        source: str(raw, 'source', where, issues),
        see_also: strList(raw, 'see_also', where, issues),
        highlight: typeof raw.highlight === 'boolean' ? raw.highlight : kind === 'term',
        highlight_zh: Array.isArray(forms) ? forms : undefined,
        file: `glossary/${file}`,
      });
    });
  }

  // Cross-checks.
  const byZh = new Map<string, string>();
  for (const t of terms) {
    for (const s of t.see_also) if (!ids.has(s)) issues.warn(`glossary:${t.id}`, `see_also 指向不存在的 id "${s}"`);
    for (const form of [t.zh, ...t.zh_variants, ...t.zh_avoid]) {
      const other = byZh.get(form);
      if (other && other !== t.id) issues.warn(`glossary:${t.id}`, `中文 "${form}" 同时属于 "${other}"`);
      byZh.set(form, t.id);
    }
  }
  return terms;
}

/** Export shape for /glossary.json (also handy for other translation groups). */
export function glossaryExport(terms: Term[]) {
  return terms.map(({ file: _file, highlight: _h, highlight_zh: _zh, ...t }) => t);
}
