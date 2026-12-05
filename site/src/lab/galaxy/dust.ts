// Procedural dust for the galaxy: bulge, arm stars, field stars, glowing haze and dark lanes.
// 8 floats per point: x, y, z, world size, r, g, b, seed. Dark-lane points come last; for them
// `r` is the absorption strength.

import { ARMS, armPoint, gauss, rng } from './layout.ts';

export function makeDust(total: number): { data: Float32Array; darkFrom: number } {
  const r = rng(20261011);
  const out = new Float32Array(total * 8);
  let i = 0;
  const put = (x: number, y: number, z: number, size: number, cr: number, cg: number, cb: number) => {
    out.set([x, y, z, size, cr, cg, cb, r()], i * 8);
    i++;
  };
  const nBulge = Math.floor(total * 0.12);
  const nArm = Math.floor(total * 0.5);
  const nField = Math.floor(total * 0.14);
  const nHaze = Math.floor(total * 0.14);
  const nDark = total - nBulge - nArm - nField - nHaze;

  for (let k = 0; k < nBulge; k++) {
    const rad = Math.abs(gauss(r)) * 0.075 + Math.pow(r(), 3) * 0.12;
    const a = r() * Math.PI * 2;
    const b = 0.35 + r() * 0.65;
    put(Math.cos(a) * rad, Math.sin(a) * rad * 0.92, gauss(r) * 0.035 * (1 - rad * 4), 0.0028 + r() * 0.003, b, b * 0.8, b * 0.55);
  }
  for (let k = 0; k < nArm; k++) {
    const arm = k % ARMS;
    const rad = 0.1 + Math.pow(r(), 0.85) * 1.02;
    const [x, y] = armPoint(arm, rad, gauss(r) * 0.045 * (0.5 + rad * 0.7));
    const hot = r();
    const b = (0.25 + Math.pow(r(), 2.5) * 0.9) * (rad < 0.25 ? 0.8 : 1);
    const c = hot > 0.7 ? [0.65, 0.78, 1] : hot > 0.15 ? [0.92, 0.94, 1] : [1, 0.82, 0.6];
    put(x, y, gauss(r) * 0.012, 0.0024 + r() * 0.0028, c[0] * b, c[1] * b, c[2] * b);
  }
  for (let k = 0; k < nField; k++) {
    const rad = Math.sqrt(r()) * 1.25;
    const a = r() * Math.PI * 2;
    const b = 0.12 + r() * 0.35;
    put(Math.cos(a) * rad, Math.sin(a) * rad, gauss(r) * 0.02, 0.0022 + r() * 0.002, b * 0.9, b * 0.9, b);
  }
  for (let k = 0; k < nHaze; k++) {
    const arm = k % ARMS;
    const rad = 0.12 + Math.pow(r(), 0.9) * 0.95;
    const [x, y] = armPoint(arm, rad, gauss(r) * 0.04 * (0.6 + rad));
    const pink = r() < 0.07;
    const b = (0.05 + r() * 0.06) * (1.2 - rad * 0.5);
    const c = pink ? [0.95, 0.3, 0.55] : rad < 0.3 ? [0.9, 0.7, 0.5] : [0.42, 0.55, 1];
    put(x, y, gauss(r) * 0.01, pink ? 0.012 + r() * 0.015 : 0.025 + r() * 0.05, c[0] * b * (pink ? 2 : 1), c[1] * b, c[2] * b);
  }
  const darkFrom = i;
  for (let k = 0; k < nDark; k++) {
    const arm = k % ARMS;
    const rad = 0.14 + Math.pow(r(), 0.9) * 0.85;
    const [x, y] = armPoint(arm, rad, -0.03 - Math.abs(gauss(r)) * 0.02 * (0.5 + rad));
    put(x, y, 0.004, 0.012 + r() * 0.03, 0.25 + r() * 0.3, 0, 0);
  }
  return { data: out, darkFrom };
}
