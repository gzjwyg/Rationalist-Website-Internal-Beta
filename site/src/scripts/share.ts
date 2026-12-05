// Quote cards for sharing a paragraph on WeChat, 小红书 etc. Drawn on a canvas
// in the browser, so nothing is uploaded anywhere.

export interface CardInput {
  zh: string;
  en?: string;
  title: string;
  titleEn?: string;
  siteName: string;
  url: string;
}

const W = 1080;
const PAD = 96;
const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const SERIF = 'Georgia,"Times New Roman",serif';
// Characters that should not start a line (simple 禁则).
const NO_START = '，。、；：？！）」』】》〉”’…,.;:?!)]';

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, words: boolean): string[] {
  const lines: string[] = [];
  const units = words ? text.split(/(\s+)/).filter(Boolean) : [...text];
  let line = '';
  for (const u of units) {
    const next = line + u;
    if (ctx.measureText(next).width > width && line.trim() && !(!words && NO_START.includes(u))) {
      lines.push(line.trimEnd());
      line = u.trimStart();
    } else line = next;
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

function clamp(lines: string[], max: number): string[] {
  if (lines.length <= max) return lines;
  const out = lines.slice(0, max);
  out[max - 1] = out[max - 1].replace(/.{1,2}$/u, '') + '…';
  return out;
}

export async function drawCard(input: CardInput): Promise<Blob | null> {
  const css = getComputedStyle(document.documentElement);
  const bg = '#fbfaf7';
  const text = '#1f1e1c';
  const muted = '#8a877f';
  const accent = css.getPropertyValue('--accent').trim() || '#2c5c8f';

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const inner = W - PAD * 2;

  ctx.font = `44px ${FONT}`;
  const zhLines = clamp(wrap(ctx, input.zh, inner, false), 14);
  ctx.font = `italic 30px ${SERIF}`;
  const enLines = input.en ? clamp(wrap(ctx, input.en, inner, true), 8) : [];

  const H = Math.max(1080, PAD + 120 + zhLines.length * 76 + (enLines.length ? 48 + enLines.length * 46 : 0) + 260);
  canvas.width = W;
  canvas.height = H;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, 14);

  let y = PAD + 40;
  ctx.font = `120px ${SERIF}`;
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.25;
  ctx.fillText('“', PAD - 12, y + 40);
  ctx.globalAlpha = 1;
  y += 90;

  ctx.fillStyle = text;
  ctx.font = `44px ${FONT}`;
  for (const l of zhLines) {
    ctx.fillText(l, PAD, y);
    y += 76;
  }

  if (enLines.length) {
    y += 20;
    ctx.fillStyle = muted;
    ctx.font = `italic 30px ${SERIF}`;
    for (const l of enLines) {
      ctx.fillText(l, PAD, y);
      y += 46;
    }
  }

  y = H - PAD - 90;
  ctx.fillStyle = accent;
  ctx.fillRect(PAD, y, 64, 4);
  y += 52;
  ctx.fillStyle = text;
  ctx.font = `600 32px ${FONT}`;
  ctx.fillText(clamp(wrap(ctx, `《${input.title}》`, inner, false), 1)[0], PAD, y);
  y += 46;
  ctx.fillStyle = muted;
  ctx.font = `26px ${FONT}`;
  ctx.fillText(`${input.siteName} · ${input.url.replace(/^https?:\/\//, '')}`, PAD, y);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
