import { getSiteData } from '../../lib/content/load/index.ts';

export function GET() {
  const { pieces, works, shows, guides } = getSiteData();
  const kinds = { article: '文章', chapter: '小说', episode: '播客' };
  const books = new Map(works.map(w => [w.slug, w.meta.title]));
  const titles = [
    ...[...works, ...shows].map((x) => [x.url, 'chapters' in x ? '小说' : '播客', x.meta.title, x.meta.title_en]),
    ...[...pieces.values()].map((p) => {
      // For numbered sections the chapter name lives in the summary.
      const { title, title_en, summary } = p.meta;
      const section = p.kind === 'chapter' && /^\d+\.\d+$/.test(title) && summary;
      const label = section ? `${books.get(p.key.split('/')[1]) ?? ''} ${title} · ${summary}`.trim() : title;
      return [p.url, kinds[p.kind], label, title_en];
    }),
    ...guides.map((g) => [g.url, '阅读指南', g.title, '']),
  ];
  return Response.json(titles);
}
