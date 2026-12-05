// Drills (训练场): practice tests in content/drills/<id>.yaml, graded in the browser
// (docs/PROGRESSION.md#drills). Unlike exams their answers ship with the page.

import path from 'node:path';
import type { Drill, DrillQuestion, Piece } from './types.ts';
import { DRILL_KINDS } from './types.ts';
import { Issues, isObj, listFiles, num, oneOf, readYaml, str, strList, SLUG } from './read.ts';
import { isDifficulty } from './difficulty.ts';

export function loadDrills(base: string, example: boolean, issues: Issues, pieces: Map<string, Piece>, skills: string[]): Drill[] {
  const dir = path.join(base, 'content', 'drills');
  const out: Drill[] = [];
  for (const file of listFiles(dir, '.yaml')) {
    const p = path.join(dir, file);
    const id = file.replace(/\.yaml$/, '');
    if (!SLUG.test(id)) {
      issues.error(p, `文件名 "${id}" 只能用小写字母、数字和连字符（它会成为网址的一部分）`);
      continue;
    }
    const raw = readYaml(p, issues);
    if (!isObj(raw)) continue;
    const drillSkills = strList(raw, 'skills', p, issues);
    for (const s of drillSkills) if (!skills.includes(s)) issues.error(p, `未知的能力 "${s}"（见 api/progression.yaml）`);
    if (!drillSkills.length) issues.warn(p, '没有 skills：成绩不会计入任何能力的「实测」');
    if (raw.difficulty !== undefined && !isDifficulty(raw.difficulty)) issues.error(p, 'difficulty 应为 1 到 5 的整数');
    const ids = new Set<string>();
    const questions: DrillQuestion[] = [];
    (Array.isArray(raw.questions) ? raw.questions : []).forEach((q, i) => {
      const where = `${p}#questions[${i + 1}]`;
      if (!isObj(q)) return issues.error(where, '题目应为对象');
      const qid = str(q, 'id', where, issues, true) ?? `q${i + 1}`;
      if (ids.has(qid)) issues.error(where, `重复的题目 id "${qid}"`);
      ids.add(qid);
      const kind = oneOf(q, 'kind', DRILL_KINDS, where, issues, 'single');
      const question: DrillQuestion = { id: qid, kind, q: str(q, 'q', where, issues, true) ?? '', explain: str(q, 'explain', where, issues) };
      const a = q.answer;
      if (kind === 'single' || kind === 'multi') {
        const options = strList(q, 'options', where, issues);
        if (options.length < 2) issues.error(where, '选择题至少需要两个 options');
        const list = kind === 'multi' ? (Array.isArray(a) ? a : [a]) : [a];
        if (kind === 'single' && Array.isArray(a)) issues.error(where, 'single 题的 answer 应为一个选项序号');
        for (const x of list)
          if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 || x >= options.length)
            issues.error(where, `answer ${JSON.stringify(x)} 不是有效的选项序号（从 0 开始）`);
        question.options = options;
        question.answer = kind === 'multi' ? (list as number[]) : (a as number);
      } else if (kind === 'truefalse' || kind === 'probability') {
        if (typeof a !== 'boolean') issues.error(where, `${kind} 题的 answer 应为 true 或 false（陈述是否为真）`);
        question.answer = !!a;
      } else if (kind === 'interval') {
        if (typeof a !== 'number' || !Number.isFinite(a)) issues.error(where, 'interval 题的 answer 应为一个数');
        question.answer = Number(a);
        question.unit = str(q, 'unit', where, issues);
      } else {
        question.rubric = strList(q, 'rubric', where, issues);
      }
      const ref = str(q, 'ref', where, issues);
      if (ref) {
        const [key, anchor] = ref.split('#');
        const piece = pieces.get(key);
        if (!piece) issues.error(where, `ref "${ref}" 找不到对应页面`);
        else if (anchor && !piece.blocks.some((b) => b.id === anchor)) issues.error(where, `ref "${ref}" 的段落不存在`);
        else question.ref = { url: `${piece.url}${anchor ? `#${anchor}` : ''}`, title: piece.meta.title };
      }
      questions.push(question);
    });
    if (!questions.length) issues.error(p, '没有题目');
    const draw = num(raw, 'draw', p, issues) ?? questions.length;
    if (draw > questions.length) issues.error(p, `draw ${draw} 大于题目数 ${questions.length}`);
    if (!Number.isInteger(draw) || draw < 1) issues.error(p, `draw 应为至少 1 的整数（现在是 ${draw}）`);
    out.push({
      id,
      url: `/train/${id}/`,
      title: str(raw, 'title', p, issues, true) ?? id,
      summary: str(raw, 'summary', p, issues),
      skills: drillSkills,
      difficulty: isDifficulty(raw.difficulty) ? raw.difficulty : undefined,
      draw: Math.min(draw, questions.length),
      questions,
      example,
    });
  }
  return out;
}
