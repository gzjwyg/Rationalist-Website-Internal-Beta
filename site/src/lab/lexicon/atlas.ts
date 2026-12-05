// One canvas atlas holds every glyph string the park draws: the approved forms, their variants
// and avoided forms (CJK, heavy sans) and the English captions (monospace). The red channel is a
// lightly blurred coverage mask the extrusion shader thresholds at 0.5; the green channel is a
// wider blur whose gradient gives the edge direction.

export const SANS = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
export const MONO = 'ui-monospace,"SFMono-Regular",Menlo,Consolas,monospace';

export interface Rect {
  /** UV rectangle (u0, v0, du, dv) with v measured upwards as WebGL samples it. */
  uv: [number, number, number, number];
  /** Pixel rectangle on the canvas. */
  px: [number, number, number, number];
  /** Width / height of the cell. */
  aspect: number;
}

export interface Atlas {
  canvas: HTMLCanvasElement;
  zh: Map<string, Rect>;
  en: Map<string, Rect>;
  /** Coverage samples of a glyph string, in cell units (x 0..aspect, y 0..1 upwards). */
  sample(r: Rect, n: number, seed?: number): Float32Array;
}

export function buildAtlas(zhs: string[], ens: string[], scale = 1): Atlas {
  const W = Math.round(4096 * scale);
  const FZ = Math.round(84 * scale);
  const HZ = Math.round(FZ * 1.22);
  const FE = Math.round(34 * scale);
  const HE = Math.round(FE * 1.5);
  const PAD = Math.round(10 * scale);
  const probe = document.createElement('canvas').getContext('2d')!;

  type Job = { s: string; w: number; h: number; font: string; en: boolean; x?: number; y?: number };
  const jobs: Job[] = [];
  probe.font = `700 ${FZ}px ${SANS}`;
  for (const s of new Set(zhs)) jobs.push({ s, w: Math.ceil(probe.measureText(s).width) + PAD * 2, h: HZ, font: probe.font, en: false });
  probe.font = `700 ${FE}px ${MONO}`;
  const spacing = Math.round(FE * 0.18);
  for (const s of new Set(ens)) {
    const u = s.toUpperCase();
    jobs.push({ s, w: Math.ceil(probe.measureText(u).width + spacing * u.length) + PAD * 2, h: HE, font: probe.font, en: true });
  }
  // Shelf packing, tallest rows first.
  let x = 0;
  let y = 0;
  let row = 0;
  for (const j of jobs) {
    j.w = Math.min(j.w, W);
    if (x + j.w > W || (row && j.h !== row)) {
      y += row;
      x = 0;
    }
    row = j.h;
    j.x = x;
    j.y = y;
    x += j.w;
  }
  const H = Math.ceil((y + row) / 64) * 64;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  const zh = new Map<string, Rect>();
  const en = new Map<string, Rect>();
  for (const j of jobs) {
    g.font = j.font;
    g.filter = j.en ? 'none' : `blur(${(1.2 * scale).toFixed(2)}px)`;
    (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = j.en ? `${spacing}px` : '0px';
    g.save();
    g.beginPath();
    g.rect(j.x!, j.y!, j.w, j.h);
    g.clip();
    const tx = j.x! + PAD;
    const ty = j.y! + j.h * (j.en ? 0.52 : 0.54);
    g.fillStyle = j.en ? '#fff' : '#f00';
    g.fillText(j.en ? j.s.toUpperCase() : j.s, tx, ty);
    if (!j.en) {
      // Green: a wider blur whose gradient gives the extrusion its side normals.
      g.globalCompositeOperation = 'lighter';
      g.filter = `blur(${(4 * scale).toFixed(2)}px)`;
      g.fillStyle = '#0f0';
      g.fillText(j.s, tx, ty);
      g.globalCompositeOperation = 'source-over';
    }
    g.restore();
    const r: Rect = {
      uv: [j.x! / W, 1 - (j.y! + j.h) / H, j.w / W, j.h / H],
      px: [j.x!, j.y!, j.w, j.h],
      aspect: j.w / j.h,
    };
    (j.en ? en : zh).set(j.s, r);
  }
  g.filter = 'none';

  function sample(r: Rect, n: number, seed = 1): Float32Array {
    const [px, py, pw, ph] = r.px;
    const data = g.getImageData(px, py, pw, ph).data;
    const pts: number[] = [];
    let s = seed * 9301 + 49297;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    let tries = 0;
    while (pts.length < n * 2 && tries++ < n * 60) {
      const fx = rnd();
      const fy = rnd();
      const i = (Math.floor(fy * ph) * pw + Math.floor(fx * pw)) * 4;
      if (data[i] > 140) pts.push(fx * r.aspect, 1 - fy);
    }
    while (pts.length < n * 2) pts.push(rnd() * r.aspect, rnd());
    return new Float32Array(pts);
  }

  return { canvas, zh, en, sample };
}
