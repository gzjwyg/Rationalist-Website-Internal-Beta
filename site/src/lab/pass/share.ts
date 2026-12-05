// 1080×1440 share image: the card at a flattering angle plus large text and the site name.
// Private data is trimmed first: the visitor code is partly masked and the date is month-only.

import { RULES, type Material } from '../../lib/progression.ts';
import type { PassRecord } from './record.ts';
import { CARD_H, CARD_W, emblem, nextNeeds, type Face } from './textures.ts';

/** The glow colour of each pass material (scene light, HUD accent, share image). */
export const MATERIAL_ACCENT: Record<Material, [number, number, number]> = {
  paper: [0.96, 0.66, 0.44],
  frosted: [0.5, 0.9, 1.0],
  aluminium: [0.72, 0.82, 0.96],
  holo: [0.62, 0.52, 1.0],
  obsidian: [1.0, 0.7, 0.3],
};
export const MATERIAL_INDEX: Record<Material, number> = { paper: 0, frosted: 1, aluminium: 2, holo: 3, obsidian: 4 };
export const accentHex = (m: Material) => '#' + MATERIAL_ACCENT[m].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');

/** Flat stand-ins for the shaders (static view and share image without WebGL). */
const FLAT_BASE: Record<Material, [string, string]> = {
  paper: ['#ddd5c4', '#c9c0ae'],
  frosted: ['#9fb2c4', '#7890a6'],
  aluminium: ['#b9bec6', '#868c96'],
  holo: ['#0a1222', '#03060c'],
  obsidian: ['#151219', '#030204'],
};

export const SHARE_W = 1080;
export const SHARE_H = 1440;
const SANS = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const SERIF = '"Songti SC","Noto Serif CJK SC",serif';
const MONO = 'ui-monospace,"SFMono-Regular",Menlo,Consolas,monospace';

export function shareRecord(r: PassRecord): PassRecord {
  return { ...r, code: r.code.replace(/-[^-]+$/, '-····'), issued: r.issued.slice(0, 7) };
}

/** Flat 2D stand-in for the 3D still, used when WebGL is unavailable. */
export function flatCard(front: Face, material: Material): HTMLCanvasElement {
  const accent = accentHex(material);
  const c = document.createElement('canvas');
  c.width = 900;
  c.height = 1140;
  const g = c.getContext('2d')!;
  const w = 600, h = (w * CARD_H) / CARD_W;
  g.translate(450, 570);
  g.transform(1, -0.06, 0.1, 1, 0, 0);
  g.translate(-w / 2, -h / 2);
  g.beginPath();
  g.roundRect(0, 0, w, h, 40);
  g.save();
  g.clip();
  const base = g.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, FLAT_BASE[material][0]);
  base.addColorStop(1, FLAT_BASE[material][1]);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  if (material === 'aluminium') {
    for (let y = 0; y < h; y += 2) {
      g.fillStyle = `rgba(255,255,255,${(0.04 + 0.06 * Math.abs(Math.sin(y * 12.9898) * 43758.5453 % 1)).toFixed(3)})`;
      g.fillRect(0, y, w, 1);
    }
  }
  if (material === 'holo') {
    const foil = g.createConicGradient(0.6, w * 0.5, h * 0.37);
    ['#ff6ad5', '#c774e8', '#7fe6ff', '#94ffd1', '#ffe08a', '#ff6ad5'].forEach((col, i, a) => foil.addColorStop(i / (a.length - 1), col));
    g.globalAlpha = 0.35;
    g.fillStyle = foil;
    g.fillRect(0, 0, w, h);
    g.globalAlpha = 1;
  }
  g.drawImage(front.ink, 0, 0, w, h);
  g.restore();
  g.strokeStyle = accent;
  g.lineWidth = 2;
  g.stroke();
  return c;
}

export function composeShare(card: HTMLCanvasElement, r: PassRecord): HTMLCanvasElement {
  const accent = accentHex(r.material);
  const c = document.createElement('canvas');
  c.width = SHARE_W;
  c.height = SHARE_H;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, SHARE_H);
  bg.addColorStop(0, '#050811');
  bg.addColorStop(0.55, '#070b16');
  bg.addColorStop(1, '#020306');
  g.fillStyle = bg;
  g.fillRect(0, 0, SHARE_W, SHARE_H);

  const glow = g.createRadialGradient(540, 580, 40, 540, 580, 620);
  glow.addColorStop(0, accent + '55');
  glow.addColorStop(1, accent + '00');
  g.fillStyle = glow;
  g.fillRect(0, 0, SHARE_W, SHARE_H);

  // Faint grid and scan lines.
  g.strokeStyle = 'rgba(127,230,255,0.05)';
  g.lineWidth = 1;
  for (let x = 0; x <= SHARE_W; x += 60) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, SHARE_H); g.stroke(); }
  for (let y = 0; y <= SHARE_H; y += 60) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(SHARE_W, y + 0.5); g.stroke(); }
  // Big faint emblem behind the card.
  emblem(g, 540, 560, 420, 'rgba(127,230,255,0.07)', 2);

  // Header.
  g.fillStyle = '#e8f0fa';
  g.font = `700 44px ${SANS}`;
  g.textBaseline = 'alphabetic';
  g.fillText('理性文库', 72, 112);
  g.font = `600 20px ${MONO}`;
  g.fillStyle = '#7fe6ff';
  g.fillText('R E S E A R C H E R   P A S S', 74, 148);
  g.textAlign = 'right';
  g.fillStyle = 'rgba(190,205,225,0.6)';
  g.fillText(`L${r.level.level} / ${r.issued}`, SHARE_W - 72, 112);
  g.textAlign = 'left';

  // Card still.
  g.shadowColor = accent + '88';
  g.shadowBlur = 80;
  g.drawImage(card, 110, 95, 860, 1140 * (860 / card.width));
  g.shadowBlur = 0;

  // Large text.
  const y0 = 1190;
  g.fillStyle = 'rgba(2,3,6,0.6)';
  g.fillRect(0, y0 - 76, SHARE_W, SHARE_H - y0 + 76);
  g.fillStyle = '#7fe6ff';
  g.font = `600 22px ${MONO}`;
  const mat = RULES.materials[r.material];
  g.fillStyle = accent;
  g.fillText(`CLEARANCE L${r.level.level} · ${r.level.en} · ${mat.en}`, 72, y0 - 24);
  g.fillStyle = '#f4f8ff';
  g.font = `700 72px ${SERIF}`;
  g.fillText(r.empty ? '我领到了研究员通行证' : `我是理性文库${r.level.zh}`, 72, y0 + 58);
  g.font = `400 28px ${SANS}`;
  g.fillStyle = 'rgba(210,222,238,0.82)';
  const line = r.empty
    ? `${mat.zh}通行证 · 从读完一篇文章开始积累经验。`
    : `${mat.zh}通行证 · 经验 ${r.xp} · 读完 ${r.items} 篇 · 校准 ${r.calib.count} 次`;
  g.fillText(line, 72, y0 + 112);
  // Progress to the next level.
  g.fillStyle = 'rgba(190,205,225,0.16)';
  g.fillRect(72, y0 + 136, 320, 6);
  g.fillStyle = accent;
  g.fillRect(72, y0 + 136, 320 * r.progress, 6);
  g.font = `500 19px ${SANS}`;
  g.fillStyle = 'rgba(190,205,225,0.7)';
  g.fillText(r.next ? `→ L${r.next.level.level}：${nextNeeds(r).join(' · ')}` : '已到最高等级', 410, y0 + 146, SHARE_W - 482);
  g.font = `600 24px ${MONO}`;
  g.fillStyle = 'rgba(190,205,225,0.55)';
  g.fillText(r.name ? `${r.name} · ${r.code}` : `${r.code} · 本机记录`, 72, y0 + 196);
  g.textAlign = 'right';
  g.fillStyle = '#e8f0fa';
  g.font = `600 26px ${SANS}`;
  g.fillText('理性文库 · 理性与 AI 安全', SHARE_W - 72, y0 + 196);
  g.textAlign = 'left';
  if (r.demo) {
    g.fillStyle = 'rgba(255,140,140,0.9)';
    g.font = `700 22px ${MONO}`;
    g.fillText('DEMO DATA', SHARE_W - 220, 148);
  }
  return c;
}
