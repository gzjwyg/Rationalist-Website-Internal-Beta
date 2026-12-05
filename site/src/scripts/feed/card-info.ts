import type { Card } from './types.ts';

export function titleOf(c: Card): string {
  switch (c.t) {
    case 'piece':
      return c.title;
    case 'quote':
      return `《${c.from}》摘录`;
    case 'term':
      return `${c.zh} ${c.en}`;
    case 'calib':
      return c.q.text;
    case 'guide':
      return c.title;
    case 'faq':
      return c.q;
    case 'dir':
      return c.title;
    case 'lab':
      return c.zh;
    case 'drill':
      return c.q;
  }
}
export function urlOf(c: Card): string {
  if (c.t === 'term') return `/glossary/#${c.id.slice(2)}`;
  if (c.t === 'calib') return '/lab/?calibrate=1';
  return c.url;
}
