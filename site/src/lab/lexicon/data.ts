// Build-time glossary snapshot for /lab/lexicon/ plus the client-side search over it.

import type { Term } from '../../lib/content/types.ts';

export interface LexTerm {
  id: string;
  en: string;
  env: string[];
  zh: string;
  zv: string[];
  za: string[];
  kind: string;
  domain: string;
  note: string;
  status: 'proposed' | 'approved';
  see: string[];
}

export interface District {
  key: string;
  zh: string;
  en: string;
}

/** Display order of the domain districts, walking away from the entrance. */
export const DISTRICTS: District[] = [
  { key: 'rationality', zh: '理性', en: 'RATIONALITY' },
  { key: 'bias', zh: '认知偏误', en: 'COGNITIVE BIAS' },
  { key: 'ai-safety', zh: 'AI 安全', en: 'AI SAFETY' },
  { key: 'ea', zh: '有效利他', en: 'EFFECTIVE ALTRUISM' },
  { key: 'community', zh: '社群', en: 'COMMUNITY' },
  { key: 'hpmor', zh: 'HPMOR', en: 'HPMOR NAMES' },
  { key: 'other', zh: '其他', en: 'OTHER' },
];

export const KIND_LABEL: Record<string, string> = { term: '术语', name: '人名', title: '作品' };

export function buildLexicon(glossary: Term[]): LexTerm[] {
  const known = new Set(DISTRICTS.map((d) => d.key));
  return glossary.map((t) => ({
    id: t.id,
    en: t.en,
    env: t.en_variants,
    zh: t.zh,
    zv: t.zh_variants,
    za: t.zh_avoid,
    kind: t.kind,
    domain: t.domain && known.has(t.domain) ? t.domain : 'other',
    note: t.note ?? '',
    status: t.status,
    see: t.see_also.filter((id) => glossary.some((g) => g.id === id)),
  }));
}

export function counts(terms: LexTerm[]) {
  return {
    term: terms.filter((t) => t.kind === 'term').length,
    name: terms.filter((t) => t.kind === 'name').length,
    title: terms.filter((t) => t.kind === 'title').length,
    avoid: terms.reduce((s, t) => s + t.za.length, 0),
    approved: terms.filter((t) => t.status === 'approved').length,
    total: terms.length,
  };
}

export interface Hit {
  term: LexTerm;
  /** The avoided form that matched, when the query is a rendering we do not use. */
  avoid: string | null;
  score: number;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s·・\-_]+/g, '');

export function search(terms: LexTerm[], q: string, limit = 6): Hit[] {
  const n = norm(q);
  if (!n) return [];
  const hits: Hit[] = [];
  for (const t of terms) {
    let best = 0;
    let avoid: string | null = null;
    const test = (s: string, exact: number, part: number, a: string | null = null) => {
      const m = norm(s);
      const sc = m === n ? exact : m.startsWith(n) ? part + 1 : m.includes(n) ? part : 0;
      if (sc > best) {
        best = sc;
        avoid = a;
      }
    };
    test(t.zh, 100, 50);
    test(t.en, 100, 50);
    t.zv.forEach((s) => test(s, 90, 40));
    t.env.forEach((s) => test(s, 90, 40));
    t.za.forEach((s) => test(s, 95, 45, s));
    if (best) hits.push({ term: t, avoid, score: best - t.zh.length * 0.01 });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
