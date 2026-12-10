import { getSiteData } from '../../lib/content/load/index.ts';

export function GET() {
  const { pieces, works, shows, guides } = getSiteData();
  const kinds = { article: '文章', chapter: '小说', episode: '播客' };
  const titles = [
    ...[...works, ...shows].map((x) => [x.url, 'chapters' in x ? '小说' : '播客', x.meta.title, x.meta.title_en]),
    ...[...pieces.values()].map((p) => [p.url, kinds[p.kind], p.meta.title, p.meta.title_en]),
    ...guides.map((g) => [g.url, '阅读指南', g.title, '']),
  ];
  return Response.json(titles);
}
