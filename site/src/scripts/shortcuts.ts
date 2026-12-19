// "?" opens a list of the keyboard shortcuts that work on the current page; "/" opens the search
// palette (scripts/palette.ts, which also handles ⌘K / Ctrl+K); "+" and "-" change the text size.

import { openSearch } from './palette.ts';
import { getPref, setPref } from './prefs.ts';
import { toast } from './store.ts';

const SIZES: [string, string][] = [
  ['s', '小'],
  ['m', '中'],
  ['l', '大'],
  ['xl', '特大'],
];

function stepSize(by: number) {
  const i = SIZES.findIndex(([v]) => v === getPref('size'));
  const next = SIZES[Math.max(0, Math.min(SIZES.length - 1, i + by))];
  if (next[0] !== getPref('size')) setPref('size', next[0]);
  toast(`字号：${next[1]}`);
}

const MOD = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl';
const KEYS: [string, string[][]][] = [
  ['全站', [['?', '显示这份说明'], ['/', '搜索'], [`${MOD} K`, '搜索（正在输入时也可用）'], ['+ -', '字号 大一号 / 小一号']]],
  ['阅读页', [['M', '切换 中文 / 对照 / 英文'], ['← →', '上一章 / 下一章（文章：路线下一篇）'], ['Esc', '关闭弹出的菜单和窗口']]],
];

function typing(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
}

function open() {
  if (document.querySelector('.keys-dlg')) return;
  const here = (group: string) =>
    group === '全站' || (group === '阅读页' && document.querySelector('[data-reader]'));
  const dlg = document.createElement('dialog');
  dlg.className = 'keys-dlg';
  dlg.innerHTML = `<div class="dlg-body"><h2>键盘快捷键</h2>${KEYS.filter(([g]) => here(g))
    .map(([g, rows]) => `<h3>${g}</h3><dl>${rows.map(([k, v]) => `<dt>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join(' ')}</dt><dd>${v}</dd>`).join('')}</dl>`)
    .join('')}<div class="actions"><button class="btn" type="button" data-close>关闭</button></div></div>`;
  dlg.addEventListener('click', (e) => (e.target === dlg || (e.target as HTMLElement).closest('[data-close]')) && dlg.close());
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

export function initShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]:not(.keys-dlg)')) return;
    if (e.key === '?') open();
    else if (e.key === '+' || e.key === '=') stepSize(1);
    else if (e.key === '-') stepSize(-1);
    else if (e.key === '/') {
      e.preventDefault();
      openSearch();
    }
  });
  document.querySelector('[data-keys]')?.addEventListener('click', open);
}
