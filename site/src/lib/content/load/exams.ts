// Loads and validates everything under content/ (and examples/ when asked).

import path from 'node:path';
import {
  isObj,
  listFiles,
  num,
  oneOf,
  readYaml,
  str,
  strList
} from '../read.ts';
import type {
  Exam,
  Piece
} from '../types.ts';

import { slugOk } from './collections.ts';
import type { Ctx, Source } from './context.ts';
import { readSkills } from './meta.ts';

const EXAM_KINDS = ['single', 'multi', 'truefalse'] as const;

/** content/exams/<id>.yaml. Questions and answers are validated here but never leave the loader:
 *  the site only lists exams, the backend draws and grades them (docs/PROGRESSION.md#exams). */
export function loadExams(src: Source, ctx: Ctx, pieces: Map<string, Piece>): Exam[] {
  const base = path.join(src.base, 'content', 'exams');
  const out: Exam[] = [];
  for (const file of listFiles(base, '.yaml')) {
    const p = path.join(base, file);
    const id = file.replace(/\.yaml$/, '');
    if (!slugOk(id, p, ctx)) continue;
    const raw = readYaml(p, ctx.issues);
    if (!isObj(raw)) continue;
    const level = num(raw, 'level', p, ctx.issues);
    if (level === undefined) ctx.issues.error(p, '缺少字段 "level"（通过后升到的等级）');
    const questions = Array.isArray(raw.questions) ? raw.questions : [];
    const ids = new Set<string>();
    const readings = new Map<string, { title: string; url: string }>();
    questions.forEach((q, i) => {
      const where = `${p}#questions[${i + 1}]`;
      if (!isObj(q)) return ctx.issues.error(where, '题目应为对象');
      const qid = str(q, 'id', where, ctx.issues, true);
      if (qid && ids.has(qid)) ctx.issues.error(where, `重复的题目 id "${qid}"`);
      if (qid) ids.add(qid);
      str(q, 'q', where, ctx.issues, true);
      const kind = oneOf(q, 'kind', EXAM_KINDS, where, ctx.issues, 'single');
      const options = strList(q, 'options', where, ctx.issues);
      const a = q.answer;
      if (kind === 'truefalse') {
        if (typeof a !== 'boolean') ctx.issues.error(where, 'truefalse 题的 answer 应为 true 或 false');
      } else {
        if (options.length < 2) ctx.issues.error(where, '选择题至少需要两个 options');
        const list = kind === 'multi' ? (Array.isArray(a) ? a : [a]) : [a];
        if (kind === 'single' && Array.isArray(a)) ctx.issues.error(where, 'single 题的 answer 应为一个选项序号');
        for (const x of list)
          if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 || x >= options.length)
            ctx.issues.error(where, `answer ${JSON.stringify(x)} 不是有效的选项序号（从 0 开始）`);
      }
      const ref = str(q, 'ref', where, ctx.issues);
      if (ref) {
        const [key, anchor] = ref.split('#');
        const piece = pieces.get(key);
        if (!piece) ctx.issues.error(where, `ref "${ref}" 找不到对应页面`);
        else {
          if (anchor && !piece.blocks.some((b) => b.id === anchor)) ctx.issues.error(where, `ref "${ref}" 的段落不存在`);
          readings.set(piece.url, { title: piece.meta.title, url: piece.url });
        }
      }
    });
    const draw = num(raw, 'draw', p, ctx.issues) ?? questions.length;
    if (draw > questions.length) ctx.issues.error(p, `draw ${draw} 大于题目数 ${questions.length}`);
    const pass = num(raw, 'pass', p, ctx.issues) ?? 0.8;
    if (pass <= 0 || pass > 1) ctx.issues.error(p, 'pass 应在 0 到 1 之间');
    const requires = isObj(raw.requires) ? raw.requires : {};
    out.push({
      id,
      url: `/exams/${id}/`,
      title: str(raw, 'title', p, ctx.issues, true) ?? id,
      summary: str(raw, 'summary', p, ctx.issues),
      level: level ?? 0,
      requires: { read: num(requires, 'read', p, ctx.issues) },
      pass,
      draw,
      time_limit: num(raw, 'time_limit', p, ctx.issues),
      count: questions.length,
      readings: [...readings.values()],
      skills: readSkills(raw, p, ctx) ?? [],
      example: src.example,
    });
  }
  return out;
}
