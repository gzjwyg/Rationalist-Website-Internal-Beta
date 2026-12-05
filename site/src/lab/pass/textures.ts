// Card faces drawn on 2D canvases: an ink layer (2×, crisp) and a mask layer the shader reads
// (R = holographic foil, G = emboss height). Shared by the WebGL card, the CSS fallback and the
// share image, so every view shows the same information.

import { SIGN_IN } from '../../config.ts';
import { LEVELS, RULES, type Material } from '../../lib/progression.ts';
import type { PassRecord } from './record.ts';

export const CARD_W = 500; // logical px; card ratio 5:8
export const CARD_H = 800;
const SANS = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const SERIF = '"Songti SC","Noto Serif CJK SC",serif';
const MONO = 'ui-monospace,"SFMono-Regular",Menlo,Consolas,monospace';

/** Ink colours per pass material: dark print on the light materials, gold on obsidian. */
export const PALETTES: Record<Material, { ink: string; dim: string; acc: string; rule: string; faint: string }> = {
  paper: { ink: 'rgba(28,30,38,0.92)', dim: 'rgba(48,50,60,0.62)', acc: '#24497f', rule: 'rgba(36,73,127,0.45)', faint: 'rgba(40,44,56,0.16)' },
  frosted: { ink: 'rgba(14,26,38,0.92)', dim: 'rgba(20,38,54,0.62)', acc: '#065f7a', rule: 'rgba(6,95,122,0.45)', faint: 'rgba(14,30,44,0.16)' },
  aluminium: { ink: 'rgba(22,25,30,0.9)', dim: 'rgba(30,34,42,0.66)', acc: '#173f68', rule: 'rgba(23,63,104,0.5)', faint: 'rgba(24,28,36,0.18)' },
  holo: { ink: 'rgba(232,240,250,0.94)', dim: 'rgba(190,205,225,0.55)', acc: '#7fe6ff', rule: 'rgba(127,230,255,0.35)', faint: 'rgba(190,205,225,0.18)' },
  obsidian: { ink: 'rgba(246,226,176,0.95)', dim: 'rgba(222,190,128,0.6)', acc: '#ffc45e', rule: 'rgba(255,196,94,0.42)', faint: 'rgba(222,190,128,0.18)' },
};
let INK = PALETTES.holo.ink;
let DIM = PALETTES.holo.dim;
let CYAN = PALETTES.holo.acc;
let RULE = PALETTES.holo.rule;
let FAINT = PALETTES.holo.faint;
function usePalette(m: Material) {
  ({ ink: INK, dim: DIM, acc: CYAN, rule: RULE, faint: FAINT } = PALETTES[m]);
}

export interface Face {
  ink: HTMLCanvasElement;
  mask: HTMLCanvasElement;
}

function canvas(scale: number) {
  const c = document.createElement('canvas');
  c.width = CARD_W * scale;
  c.height = CARD_H * scale;
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);
  return { c, ctx };
}

/** Deterministic hash → 0..1, for the decorative strips. */
function hash(s: string, i: number) {
  let h = 2166136261 ^ i;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, font: string, color = INK, align: CanvasTextAlign = 'left', spacing = 0) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${spacing}px`;
  ctx.fillText(s, x, y);
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '0px';
}

function fit(ctx: CanvasRenderingContext2D, s: string, max: number, font: string) {
  ctx.font = font;
  if (ctx.measureText(s).width <= max) return s;
  let t = s;
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}

/** The site emblem: circle = territory, offset square = map, crosshair through both. */
export function emblem(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, stroke: string, lw: number) {
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  const s = r * 1.05;
  ctx.strokeRect(cx - s / 2 + r * 0.22, cy - s / 2 - r * 0.18, s, s);
  ctx.beginPath();
  ctx.moveTo(cx - r * 1.35, cy);
  ctx.lineTo(cx - r * 0.25, cy);
  ctx.moveTo(cx + r * 0.25, cy);
  ctx.lineTo(cx + r * 1.35, cy);
  ctx.moveTo(cx, cy - r * 1.35);
  ctx.lineTo(cx, cy - r * 0.25);
  ctx.moveTo(cx, cy + r * 0.25);
  ctx.lineTo(cx, cy + r * 1.35);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, lw * 1.4, 0, Math.PI * 2);
  ctx.fillStyle = stroke;
  ctx.fill();
  ctx.restore();
}

function corners(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, l: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const [px, py, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
    ctx.moveTo(px + dx * l, py);
    ctx.lineTo(px, py);
    ctx.lineTo(px, py + dy * l);
  }
  ctx.stroke();
}

function barcode(ctx: CanvasRenderingContext2D, seed: string, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  let px = x;
  let i = 0;
  while (px < x + w) {
    const bw = 1 + Math.floor(hash(seed, i++) * 3.2);
    if (i % 2) ctx.fillRect(px, y, bw, h);
    px += bw + 0.6;
  }
}

/** Glowing emboss drawn into G with a blur so the shader gets soft slopes. */
function emboss(mask: CanvasRenderingContext2D, draw: (ctx: CanvasRenderingContext2D) => void, blur = 2.5) {
  const { c, ctx } = canvas(1);
  draw(ctx);
  mask.save();
  mask.globalCompositeOperation = 'lighter';
  mask.filter = `blur(${blur}px)`;
  mask.drawImage(c, 0, 0, CARD_W, CARD_H);
  mask.restore();
}

function maskBase() {
  const m = canvas(1);
  m.ctx.fillStyle = '#000';
  m.ctx.fillRect(0, 0, CARD_W, CARD_H);
  return m;
}

const FOIL = 'rgb(255,0,0)';
const BUMP = 'rgb(0,255,0)';

const XP_LABEL: Record<string, string> = {
  checkin: '签到', read: '阅读', calibration: '校准', drill: '训练', comment: '评论', upvote: '获赞', upvote_received: '获赞', report: '报错', report_accepted: '报错', exam: '考核', exam_pass: '考核',
};

/** "还差 158 经验 · 通过考核 tools-1 · 需登录" — what the next level needs, in words. */
export function nextNeeds(r: PassRecord): string[] {
  if (!r.next) return [];
  const n = r.next;
  return [
    n.xpMissing > 0 ? `还差 ${n.xpMissing} 经验` : '经验已够',
    SIGN_IN && n.exam ? `通过考核 ${n.exam}` : '',
    SIGN_IN && n.needsLogin ? '需要登录账号' : '',
  ].filter(Boolean);
}

export function drawFront(r: PassRecord, scale = 2): Face {
  usePalette(r.material);
  const { c, ctx } = canvas(scale);
  const m = maskBase();
  const mk = m.ctx;
  const lv = r.level;

  // Header
  text(ctx, '理性文库', 40, 74, `700 34px ${SANS}`, INK, 'left', 4);
  text(ctx, 'RESEARCHER PASS', 42, 100, `600 13px ${MONO}`, CYAN, 'left', 5.2);
  text(ctx, '研究员通行证', 460, 72, `500 14px ${SANS}`, DIM, 'right', 3);
  text(ctx, `NO. ${r.code}`, 460, 98, `500 11px ${MONO}`, DIM, 'right', 1.5);
  ctx.fillStyle = RULE;
  ctx.fillRect(40, 118, 420, 1);

  // Foil strip down the left edge and a foil header bar
  mk.fillStyle = FOIL;
  mk.fillRect(0, 140, 18, 520);
  mk.fillRect(40, 116, 420, 5);

  // Emblem: embossed and foiled, with a faint ink outline for legibility
  const ex = 250, ey = 296, er = 88;
  emblem(ctx, ex, ey, er, RULE, 1.2);
  emboss(mk, (g) => emblem(g, ex, ey, er, BUMP, 7), 3);
  mk.save();
  mk.globalCompositeOperation = 'lighter';
  emblem(mk, ex, ey, er, FOIL, 4);
  mk.restore();
  corners(ctx, 114, 160, 272, 272, 16, RULE);
  const mat = RULES.materials[r.material];
  text(ctx, `${mat.en} · ${mat.zh}`, 250, 456, `500 10px ${MONO}`, DIM, 'center', 3);

  // Clearance
  text(ctx, `CLEARANCE · L${lv.level}`, 40, 504, `600 12px ${MONO}`, CYAN, 'left', 4);
  const tierFont = `700 ${lv.zh.length > 4 ? 44 : 54}px ${SERIF}`;
  text(ctx, lv.zh, 38, 566, tierFont, INK, 'left', 5);
  mk.save();
  mk.globalCompositeOperation = 'lighter';
  text(mk, lv.zh, 38, 566, tierFont, FOIL, 'left', 5);
  mk.restore();
  text(ctx, lv.en, 40, 592, `600 12px ${MONO}`, DIM, 'left', 4);

  // Level pips L0–L4
  for (let i = 0; i < LEVELS.length; i++) {
    const on = i <= lv.level;
    const x = 318 + i * 29;
    ctx.fillStyle = on ? CYAN : FAINT;
    ctx.fillRect(x, 500, 24, 6);
    if (on) {
      mk.fillStyle = FOIL;
      mk.fillRect(x, 500, 24, 6);
    }
    text(ctx, `L${i}`, x + 12, 522, `500 10px ${MONO}`, i === lv.level ? INK : DIM, 'center');
  }

  // Experience and the way to the next level
  ctx.fillStyle = FAINT;
  ctx.fillRect(40, 612, 420, 1);
  text(ctx, 'XP / 经验', 40, 638, `500 10px ${MONO}`, DIM, 'left', 2);
  const nx = r.next;
  text(ctx, String(r.xp), 40, 672, `700 30px ${MONO}`, INK);
  const xpW = ctx.measureText(String(r.xp)).width;
  text(ctx, nx ? `/ ${nx.level.xp}` : 'MAX', 40 + xpW + 8, 672, `500 13px ${MONO}`, DIM);
  ctx.fillStyle = FAINT;
  ctx.fillRect(240, 660, 220, 6);
  ctx.fillStyle = CYAN;
  ctx.fillRect(240, 660, 220 * r.progress, 6);
  mk.fillStyle = FOIL;
  mk.fillRect(240, 660, 220 * r.progress, 6);
  const needs = nextNeeds(r);
  text(ctx, fit(ctx, needs.join(' · ') || '已到最高等级', 220, `400 12px ${SANS}`), 460, 642, `400 12px ${SANS}`, DIM, 'right');

  // Holder
  const holder = SIGN_IN && r.name ? `账号 · ${r.name}` : r.empty ? '尚无记录 · 轻触卡片查看如何开始'
    : SIGN_IN ? '本机记录 · 登录后保存到账号' : '本机记录';
  text(ctx, fit(ctx, holder, 300, `500 13px ${SANS}`), 40, 712, `500 13px ${SANS}`, r.name ? INK : DIM);
  text(ctx, `ISSUED ${r.issued}`, 460, 712, `500 11px ${MONO}`, DIM, 'right', 1);

  barcode(ctx, r.code, 40, 740, 300, 18, DIM);
  mk.globalAlpha = 0.6;
  barcode(mk, r.code, 40, 740, 300, 18, FOIL);
  mk.globalAlpha = 1;
  text(ctx, 'RW/PASS', 460, 756, `700 13px ${MONO}`, DIM, 'right', 3);

  if (r.demo) demoMark(ctx);
  return { ink: c, mask: m.c };
}

function demoMark(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.strokeStyle = 'rgba(214,60,60,0.85)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(392, 14, 72, 22);
  text(ctx, 'DEMO', 428, 30, `700 12px ${MONO}`, 'rgba(220,70,70,0.95)', 'center', 4);
  ctx.restore();
}

function sparkline(ctx: CanvasRenderingContext2D, vals: number[], x: number, y: number, w: number, h: number) {
  ctx.strokeStyle = FAINT;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  ctx.beginPath();
  vals.forEach((v, i) => {
    const px = x + 6 + (i / Math.max(1, vals.length - 1)) * (w - 12);
    const py = y + 6 + Math.min(1, v) * (h - 12);
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  });
  ctx.strokeStyle = CYAN;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  vals.forEach((v, i) => {
    ctx.fillStyle = CYAN;
    ctx.fillRect(x + 6 + (i / Math.max(1, vals.length - 1)) * (w - 12) - 2, y + 6 + Math.min(1, v) * (h - 12) - 2, 4, 4);
  });
}

function bar(ctx: CanvasRenderingContext2D, mk: CanvasRenderingContext2D, frac: number, x: number, y: number, w: number) {
  ctx.fillStyle = FAINT;
  ctx.fillRect(x, y, w, 4);
  ctx.fillStyle = CYAN;
  ctx.fillRect(x, y, frac * w, 4);
  mk.fillStyle = FOIL;
  mk.fillRect(x, y, frac * w, 4);
}

export function drawBack(r: PassRecord, scale = 2): Face {
  usePalette(r.material);
  const { c, ctx } = canvas(scale);
  const m = maskBase();
  const mk = m.ctx;

  text(ctx, '研究记录', 40, 70, `700 28px ${SANS}`, INK, 'left', 4);
  text(ctx, 'RESEARCH LOG', 42, 94, `600 12px ${MONO}`, CYAN, 'left', 5);
  text(ctx, `L${r.level.level} · ${r.level.zh}`, 460, 70, `600 14px ${SANS}`, DIM, 'right', 2);
  text(ctx, r.name ? fit(ctx, r.name, 160, `500 12px ${SANS}`) : '本机记录', 460, 94, `500 12px ${SANS}`, DIM, 'right');
  ctx.fillStyle = RULE;
  ctx.fillRect(40, 112, 420, 1);
  mk.fillStyle = FOIL;
  mk.fillRect(40, 110, 420, 5);
  emboss(mk, (g) => emblem(g, 430, 760, 16, BUMP, 4), 1.5);

  if (r.empty) {
    const x = RULES.xp;
    text(ctx, '这张通行证还是空白的。', 40, 180, `600 24px ${SERIF}`, INK);
    text(ctx, '我们不替你编造任何数字：', 40, 220, `400 15px ${SANS}`, DIM);
    text(ctx, '每一点经验，都来自你在本站真实完成的事。', 40, 244, `400 15px ${SANS}`, DIM);
    const step = (n: string, zh: string, en: string, url: string, y: number) => {
      corners(ctx, 40, y - 30, 420, 76, 10, RULE);
      text(ctx, n, 62, y + 6, `700 28px ${MONO}`, CYAN);
      text(ctx, zh, 116, y, `600 17px ${SANS}`, INK);
      text(ctx, en, 116, y + 24, `500 11px ${MONO}`, DIM, 'left', 2);
      text(ctx, url, 440, y + 24, `500 12px ${MONO}`, CYAN, 'right');
    };
    step('01', `读完一篇文章 +${x.read.base} 起`, 'FINISH A PIECE', '/library/', 314);
    step('02', `完成一次校准 +${x.calibration}`, 'CALIBRATE', '/lab/?calibrate=1', 410);
    step('03', `每天首次访问 +${x.checkin}`, 'DAILY CHECK-IN', '/', 506);
    text(ctx, `累计 ${LEVELS[1].xp} 经验升到 L1 · ${LEVELS[1].zh}`, 40, 598, `500 14px ${SANS}`, INK);
    text(ctx, SIGN_IN ? '未登录时记录只存在这个浏览器里。' : '记录保存在这个浏览器里。', 40, 624, `400 13px ${SANS}`, DIM);
  } else {
    // Experience
    text(ctx, 'EXPERIENCE / 经验', 40, 146, `600 11px ${MONO}`, CYAN, 'left', 3);
    text(ctx, String(r.xp), 40, 196, `700 44px ${MONO}`, INK);
    ctx.font = `700 44px ${MONO}`;
    const w = ctx.measureText(String(r.xp)).width;
    text(ctx, r.streak > 1 ? `经验 · 连续 ${r.streak} 天` : '经验', 40 + w + 10, 196, `400 14px ${SANS}`, DIM);
    const parts = Object.entries(r.breakdown).filter(([, v]) => v > 0).map(([k, v]) => `${XP_LABEL[k] ?? k} ${v}`);
    text(ctx, fit(ctx, parts.join(' · ') || '—', 200, `500 12px ${SANS}`), 460, 160, `500 12px ${SANS}`, DIM, 'right');
    bar(ctx, mk, r.progress, 40, 214, 420);
    if (r.next) {
      text(ctx, `NEXT · L${r.next.level.level} ${r.next.level.zh} · ${RULES.materials[r.next.level.material].zh}`, 40, 246, `600 11px ${MONO}`, CYAN, 'left', 1.5);
      text(ctx, nextNeeds(r).join(' · '), 40, 270, `500 14px ${SANS}`, INK);
    } else {
      text(ctx, 'MAX CLEARANCE · 最高等级', 40, 246, `600 11px ${MONO}`, CYAN, 'left', 2);
    }

    // Calibration
    text(ctx, 'CALIBRATION / 校准', 40, 318, `600 11px ${MONO}`, CYAN, 'left', 3);
    text(ctx, String(r.calib.count), 40, 360, `700 34px ${MONO}`, INK);
    text(ctx, '次校准', 40 + 22 * String(r.calib.count).length + 6, 360, `400 14px ${SANS}`, DIM);
    if (r.calib.last) {
      const l = r.calib.last;
      text(ctx, `上次 ${l.conf}% · ${l.correct ? '命中 HIT' : '落空 MISS'}`, 40, 386, `500 13px ${SANS}`, INK);
    } else {
      text(ctx, '尚未校准 · 去 /lab/ 试一次', 40, 386, `400 13px ${SANS}`, DIM);
    }
    if (r.calib.brier.length >= 2) {
      sparkline(ctx, r.calib.brier, 260, 324, 200, 54);
      text(ctx, 'BRIER ↓ BETTER', 460, 394, `500 9px ${MONO}`, DIM, 'right', 2);
    } else if (r.calib.brier.length === 1) {
      text(ctx, 'BRIER', 460, 336, `500 10px ${MONO}`, DIM, 'right', 2);
      text(ctx, r.calib.brier[0].toFixed(3), 460, 364, `600 24px ${MONO}`, INK, 'right');
    }

    // Reading
    text(ctx, 'READING / 阅读', 40, 430, `600 11px ${MONO}`, CYAN, 'left', 3);
    let y = 458;
    const row = (label: string, done: number, total: number) => {
      text(ctx, fit(ctx, label, 300, `500 14px ${SANS}`), 40, y, `500 14px ${SANS}`, INK);
      text(ctx, `${done}/${total}`, 460, y, `600 14px ${MONO}`, INK, 'right');
      bar(ctx, mk, total ? done / total : 0, 40, y + 9, 420);
      y += 38;
    };
    row('文章 · 读完', r.articles.done, r.articles.total);
    for (const wk of r.works.slice(0, r.skills.length ? 1 : 3)) row(`《${wk.title}》章节`, wk.done, wk.total);
    row('播客 · 听完', r.episodes.done, r.episodes.total);

    // Skills: the three strongest, rank from reading and the tested score.
    if (r.skills.length) {
      text(ctx, 'SKILLS / 能力', 40, y + 8, `600 11px ${MONO}`, CYAN, 'left', 3);
      r.skills.forEach((s, i) => {
        const x = 40 + i * 144;
        text(ctx, s.zh, x, y + 40, `600 16px ${SANS}`, INK);
        text(ctx, s.rank, x + 38, y + 40, `500 12px ${SANS}`, DIM);
        text(ctx, s.tested === null ? '实测 —' : `实测 ${Math.round(s.tested * 100)}%`, x, y + 62, `500 12px ${MONO}`, s.tested === null ? DIM : INK);
      });
    }
  }

  // Machine-readable-looking (decorative) strip
  ctx.fillStyle = FAINT;
  ctx.fillRect(0, 672, CARD_W, 128);
  barcode(ctx, r.code + 'b', 40, 688, 340, 26, DIM);
  mk.globalAlpha = 0.7;
  barcode(mk, r.code + 'b', 40, 688, 340, 26, FOIL);
  mk.globalAlpha = 1;
  const mrz1 = `RW<PASS<<L${r.level.level}<<${r.code.replace(/-/g, '<')}<<<<<<<<<<`.slice(0, 36);
  const mrz2 = `${r.issued.replace(/\./g, '')}<${String(r.xp).padStart(5, '0')}<${String(r.calib.count).padStart(2, '0')}<<<<<<<<<<<<<<<<<<<`.slice(0, 36);
  text(ctx, mrz1, 40, 744, `500 13px ${MONO}`, DIM, 'left', 1.2);
  text(ctx, mrz2, 40, 766, `500 13px ${MONO}`, DIM, 'left', 1.2);

  if (r.demo) demoMark(ctx);
  return { ink: c, mask: m.c };
}
