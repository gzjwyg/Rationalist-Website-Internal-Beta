// Slab faces: every real item (and one shared RESERVED face) drawn with a 2D canvas into one atlas.
// Cells are 1024×704, i.e. 2× the nominal 512×352 face, so Chinese stays crisp up close.

import type { ArchiveItem } from './data.ts';
import { KIND_LABEL, STATUS_LABEL } from './data.ts';

export const CELL_W = 1024;
export const CELL_H = 704;
export const COLS = 2;

const SANS = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const SERIF = '"Songti SC","Noto Serif CJK SC",serif';
const MONO = 'ui-monospace,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace';
const KIND_EN = { article: 'ARTICLE', chapter: 'FICTION', episode: 'AUDIO' } as const;
const STATUS_EN = { machine_draft: 'MACHINE DRAFT', reviewed: 'REVIEWED', polished: 'POLISHED', unverified: 'UNVERIFIED' } as const;
export const STATUS_COLOR = { machine_draft: '#f5b400', reviewed: '#8fdcef', polished: '#f3e7c9', unverified: '#bfc7c2' } as const;

/** Breaks text into lines no wider than `max`, char by char (CJK has no spaces to break on). */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const ch of text) {
    if (ctx.measureText(line + ch).width > max && line) {
      out.push(line);
      line = ch;
      if (out.length === lines) break;
    } else line += ch;
  }
  if (out.length < lines && line) out.push(line);
  if (out.length === lines && out.join('').length < [...text].length) out[lines - 1] = out[lines - 1].slice(0, -1) + '…';
  return out;
}

function marks(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, s: number) {
  ctx.beginPath();
  for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
    ctx.moveTo(cx + dx * s, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * s);
  }
  ctx.stroke();
}

function drawItem(ctx: CanvasRenderingContext2D, it: ArchiveItem) {
  const W = CELL_W, H = CELL_H, P = 64;
  ctx.strokeStyle = 'rgba(220,236,245,0.55)';
  ctx.lineWidth = 2;
  marks(ctx, 28, 28, W - 56, H - 56, 26);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#eaf6fb';
  ctx.font = `600 46px ${MONO}`;
  ctx.letterSpacing = '6px';
  ctx.fillText(it.code, P, P + 58);
  ctx.letterSpacing = '4px';
  ctx.font = `400 24px ${MONO}`;
  ctx.fillStyle = 'rgba(220,236,245,0.6)';
  ctx.textAlign = 'right';
  ctx.fillText(`${KIND_EN[it.kind]} / ${KIND_LABEL[it.kind]}`, W - P, P + 52);
  ctx.textAlign = 'left';
  ctx.letterSpacing = '0px';

  ctx.fillStyle = 'rgba(220,236,245,0.35)';
  ctx.fillRect(P, P + 86, W - 2 * P, 2);
  ctx.fillStyle = '#9fe6ff';
  ctx.fillRect(P, P + 84, 120, 6);

  ctx.fillStyle = '#ffffff';
  ctx.font = `600 82px ${SERIF}`;
  const lines = wrap(ctx, it.title, W - 2 * P, 2);
  lines.forEach((l, i) => ctx.fillText(l, P, P + 200 + i * 100));
  const yEn = P + 200 + (lines.length - 1) * 100 + 62;
  ctx.font = `400 30px ${SANS}`;
  ctx.fillStyle = 'rgba(225,240,248,0.66)';
  ctx.fillText(wrap(ctx, it.titleEn, W - 2 * P, 1)[0] ?? '', P, yEn);

  // Status stamp: a slightly rotated double-ruled box.
  const color = STATUS_COLOR[it.status];
  ctx.save();
  ctx.translate(P + 6, H - P - 30);
  ctx.rotate(-0.045);
  ctx.font = `700 34px ${SANS}`;
  const zh = STATUS_LABEL[it.status];
  const en = STATUS_EN[it.status];
  const zw = ctx.measureText(zh).width;
  ctx.font = `500 20px ${MONO}`;
  const ew = ctx.measureText(en).width;
  const bw = zw + ew + 62;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.strokeRect(0, -46, bw, 62);
  ctx.lineWidth = 1;
  ctx.strokeRect(6, -40, bw - 12, 50);
  ctx.fillStyle = color;
  ctx.font = `700 34px ${SANS}`;
  ctx.fillText(zh, 20, -2);
  ctx.font = `500 20px ${MONO}`;
  ctx.fillText(en, 40 + zw, -6);
  ctx.restore();

  ctx.textAlign = 'right';
  ctx.font = `400 28px ${SANS}`;
  ctx.fillStyle = 'rgba(225,240,248,0.78)';
  ctx.fillText(it.topics.map((t) => '# ' + t).join('   '), W - P, H - P - 36);
  ctx.textAlign = 'left';
}

function drawReserved(ctx: CanvasRenderingContext2D) {
  const W = CELL_W, H = CELL_H, P = 64;
  ctx.strokeStyle = 'rgba(200,220,232,0.35)';
  ctx.lineWidth = 2;
  marks(ctx, 28, 28, W - 56, H - 56, 22);
  ctx.fillStyle = 'rgba(200,220,232,0.5)';
  ctx.font = `500 34px ${MONO}`;
  ctx.letterSpacing = '10px';
  ctx.fillText('RESERVED', P, P + 50);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = 'rgba(200,220,232,0.22)';
  ctx.fillRect(P, P + 76, 260, 2);
  // Empty title lines, drawn as faint bars.
  ctx.fillStyle = 'rgba(200,220,232,0.07)';
  ctx.fillRect(P, P + 170, W * 0.62, 54);
  ctx.fillRect(P, P + 250, W * 0.4, 54);
}

/** Cells 0..n-1 are the items; cell n is the RESERVED face. */
export function drawAtlas(items: ArchiveItem[]): { canvas: HTMLCanvasElement; rows: number } {
  const rows = Math.ceil((items.length + 1) / COLS);
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLS;
  canvas.height = CELL_H * rows;
  const ctx = canvas.getContext('2d')!;
  const cell = (i: number, draw: () => void) => {
    ctx.save();
    ctx.translate((i % COLS) * CELL_W, Math.floor(i / COLS) * CELL_H);
    ctx.beginPath();
    ctx.rect(0, 0, CELL_W, CELL_H);
    ctx.clip();
    draw();
    ctx.restore();
  };
  items.forEach((it, i) => cell(i, () => drawItem(ctx, it)));
  cell(items.length, () => drawReserved(ctx));
  return { canvas, rows };
}
