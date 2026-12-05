// Mini radar in a HUD corner: the constellation top-down, with the camera's position and heading.

import type { LabData } from './types.ts';

export function createRadar(canvas: HTMLCanvasElement, data: LabData) {
  const S = 132;
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = canvas.height = S * dpr;
  const g = canvas.getContext('2d')!;
  g.scale(dpr, dpr);
  const R = S / 2 - 6;
  const range = 120; // world units at the rim
  const term = data.nodes.map((n) => n.kind === 'term');
  let selected = -1;
  let lastDraw = 0;
  let sweep = 0;

  function draw(cx: number, cz: number, yaw: number, now: number) {
    g.clearRect(0, 0, S, S);
    g.save();
    g.translate(S / 2, S / 2);
    // Rings and cross.
    g.strokeStyle = 'rgba(236,233,225,0.22)';
    g.lineWidth = 1;
    for (const k of [1, 0.66, 0.33]) {
      g.beginPath();
      g.arc(0, 0, R * k, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(-R, 0);
    g.lineTo(R, 0);
    g.moveTo(0, -R);
    g.lineTo(0, R);
    g.stroke();
    // Sweep.
    sweep = (now / 1000) * 1.4;
    const grad = g.createConicGradient?.(sweep, 0, 0);
    if (grad) {
      grad.addColorStop(0, 'rgba(43,183,208,0.28)');
      grad.addColorStop(0.12, 'rgba(43,183,208,0)');
      grad.addColorStop(1, 'rgba(43,183,208,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, R, 0, Math.PI * 2);
      g.fill();
    }
    const k = R / range;
    // Nodes.
    for (let i = 0; i < data.nodes.length; i++) {
      const x = data.pos[i * 3] * k, y = data.pos[i * 3 + 2] * k;
      if (x * x + y * y > R * R) continue;
      g.fillStyle = i === selected ? '#f5b400' : term[i] ? 'rgba(236,233,225,0.8)' : 'rgba(236,233,225,0.3)';
      const s = i === selected ? 3 : term[i] ? 1.4 : 1;
      g.fillRect(x - s / 2, y - s / 2, s, s);
    }
    // Camera: a position dot and a view cone.
    let px = cx * k, py = cz * k;
    const d = Math.hypot(px, py);
    if (d > R) {
      px *= R / d;
      py *= R / d;
    }
    const a = -yaw - Math.PI / 2; // camera looks toward -z rotated by yaw, in screen space
    g.fillStyle = 'rgba(245,180,0,0.18)';
    g.beginPath();
    g.moveTo(px, py);
    g.arc(px, py, 26, a - 0.45, a + 0.45);
    g.closePath();
    g.fill();
    g.fillStyle = '#f5b400';
    g.beginPath();
    g.arc(px, py, 2.4, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  return {
    update(cx: number, cz: number, yaw: number, force = false) {
      const now = performance.now();
      if (!force && now - lastDraw < 66) return;
      lastDraw = now;
      draw(cx, cz, yaw, force ? 800 : now);
    },
    select(i: number | null) {
      selected = i ?? -1;
    },
  };
}
