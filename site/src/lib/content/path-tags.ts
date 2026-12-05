/** Structural G2 metadata guard; accepted-ID filtering belongs to the offline publisher. */
export function validatePathMetadata(meta: Record<string, unknown>): void {
  if ('concepts' in meta) throw new Error('请把旧 concepts 字段拆分为 about 和 uses，不能自动转换。');
  for (const [name, cap] of [['about', 3], ['uses', 20]] as const) {
    const ids = meta[name] === undefined ? [] : meta[name];
    if (!Array.isArray(ids) || ids.length > cap || ids.some(id => typeof id !== 'string' || id.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) || new Set(ids).size !== ids.length)
      throw new Error(`${name} 必须是不重复的概念 ID 数组，最多 ${cap} 项。`);
  }
  const about = (meta.about ?? []) as string[], uses = (meta.uses ?? []) as string[];
  if (uses.length && !about.length) throw new Error('填写 uses 前必须填写 about。');
  if (about.some(id => uses.includes(id))) throw new Error('about 和 uses 不能包含相同 ID。');
}
