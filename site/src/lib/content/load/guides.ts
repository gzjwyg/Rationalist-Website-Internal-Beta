// Loads and validates everything under content/ (and examples/ when asked).

import path from 'node:path';
import type { Obj } from '../read.ts';
import {
  isObj,
  listFiles,
  num,
  readYaml,
  str
} from '../read.ts';
import type {
  Guide,
  GuideItem,
  SiteData
} from '../types.ts';

import { slugOk } from './collections.ts';
import type { Ctx, Source } from './context.ts';

const KIND_LABEL: Record<string, string> = {
  library: '文章',
  fiction: '小说',
  chapter: '章节',
  podcasts: '播客',
  episode: '播客单集',
  faq: '问答',
  directory: '外部译文',
  external: '外部链接',
};

export function loadGuides(src: Source, ctx: Ctx): { guide: Guide; refs: { item: Obj; where: string }[] }[] {
  const base = path.join(src.base, 'content', 'guides');
  const out: { guide: Guide; refs: { item: Obj; where: string }[] }[] = [];
  for (const file of listFiles(base, '.yaml')) {
    const p = path.join(base, file);
    const slug = file.replace(/\.yaml$/, '');
    if (!slugOk(slug, p, ctx)) continue;
    const raw = readYaml(p, ctx.issues);
    if (!isObj(raw)) continue;
    const refs: { item: Obj; where: string }[] = [];
    if (Array.isArray(raw.items))
      raw.items.forEach((it, i) => {
        if (isObj(it)) refs.push({ item: it, where: `${p}#items[${i + 1}]` });
        else ctx.issues.error(`${p}#items[${i + 1}]`, '条目应为对象（含 ref）');
      });
    out.push({
      guide: {
        slug,
        url: `/guides/${slug}/`,
        title: str(raw, 'title', p, ctx.issues, true) ?? slug,
        motivation: str(raw, 'motivation', p, ctx.issues, true) ?? '',
        summary: str(raw, 'summary', p, ctx.issues),
        order: num(raw, 'order', p, ctx.issues) ?? 100,
        items: [],
        drill: str(raw, 'drill', p, ctx.issues),
        example: src.example,
      },
      refs,
    });
  }
  return out;
}

export function resolveGuideItem(item: Obj, where: string, data: Omit<SiteData, 'guides' | 'exams' | 'drills' | 'issues' | 'backlinks'>, ctx: Ctx): GuideItem | null {
  const ref = str(item, 'ref', where, ctx.issues, true);
  if (!ref) return null;
  const note = str(item, 'note', where, ctx.issues);
  const title = str(item, 'title', where, ctx.issues);
  if (/^https?:\/\//.test(ref)) {
    if (!title) ctx.issues.error(where, '外部链接需要 title');
    return { ref, note, title: title ?? ref, url: ref, external: true, kindLabel: KIND_LABEL.external };
  }
  const parts = ref.split('/');
  const fail = () => {
    ctx.issues.error(where, `找不到 ref "${ref}"`);
    return null;
  };
  switch (parts[0]) {
    case 'library': {
      const p = data.pieces.get(ref);
      return p ? { ref, note, title: title ?? p.meta.title, url: p.url, external: false, kindLabel: KIND_LABEL.library, pieceKey: p.key } : fail();
    }
    case 'fiction':
    case 'podcasts': {
      if (parts.length === 3) {
        const p = data.pieces.get(ref);
        const label = parts[0] === 'fiction' ? KIND_LABEL.chapter : KIND_LABEL.episode;
        return p ? { ref, note, title: title ?? p.meta.title, url: p.url, external: false, kindLabel: label, pieceKey: p.key } : fail();
      }
      const group = parts[0] === 'fiction' ? data.works.find((w) => w.slug === parts[1]) : data.shows.find((s) => s.slug === parts[1]);
      return group ? { ref, note, title: title ?? group.meta.title, url: group.url, external: false, kindLabel: KIND_LABEL[parts[0]] } : fail();
    }
    case 'faq': {
      const f = data.faqs.find((x) => x.slug === parts[1]);
      return f ? { ref, note, title: title ?? f.question, url: f.url, external: false, kindLabel: KIND_LABEL.faq } : fail();
    }
    case 'directory': {
      const d = data.directory.find((x) => x.id === parts[1]);
      return d ? { ref, note, title: title ?? d.title, url: d.url, external: true, kindLabel: `${KIND_LABEL.directory} · ${d.platform}` } : fail();
    }
    default:
      return fail();
  }
}
