// The opening as a pure function of time: ground → tilt up → lift-off → turn to the constellation.
// Pure so that ?shot= states are exact and returning visitors can start anywhere.

export type V3 = [number, number, number];

/** Local frame: x east, y up, yaw 0 looks toward -z. The planet has radius 1. */
export const ALT_FINAL = 0.32;
export const YAW_GC = 0;
export const YAW_SUN = 0.8;
export const YAW_C = 2.75;
export const PITCH_C = 0.44;

export const T = { look: 0.3, tilt: 2.4, lift: 5.9, turn: 9.6, end: 12.2, reveal: 13.8 };

const DEG = Math.PI / 180;
export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
export const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
export const smooth = (a: number, b: number, x: number) => {
  const u = clamp((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};

export function dirFrom(yaw: number, pitch: number): V3 {
  const c = Math.cos(pitch);
  return [Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c];
}
export const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The sun sits just below the limb seen from the final altitude: dawn breaks as we rise. */
export const SUN: V3 = dirFrom(YAW_SUN, -Math.acos(1 / (1 + ALT_FINAL)) + 0.9 * DEG);

/** Galactic basis in local coordinates: centre low over the yaw-0 horizon, plane arching near the zenith. */
const gx = dirFrom(YAW_GC, 21 * DEG);
const east: V3 = [1, 0, 0];
const upish = norm(cross(east, gx));
const gz = norm([east[0] * Math.cos(9 * DEG) + upish[0] * Math.sin(9 * DEG), upish[1] * Math.sin(9 * DEG), upish[2] * Math.sin(9 * DEG)]);
const gy = cross(gz, gx);
export const GAL_BASIS: [V3, V3, V3] = [gx, gy, gz];

/** Equatorial → galactic (J2000). Rows. */
const EQ2GAL: [V3, V3, V3] = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.444829630, 0.7469822445],
  [-0.867666149, -0.1980763734, 0.4559837762],
];

/** Right ascension (hours) and declination (degrees) of a local direction. */
export function raDec(d: V3): [number, number] {
  const g: V3 = [dot(gx, d), dot(gy, d), dot(gz, d)];
  const e: V3 = [0, 1, 2].map((j) => EQ2GAL[0][j] * g[0] + EQ2GAL[1][j] * g[1] + EQ2GAL[2][j] * g[2]) as V3;
  const ra = (Math.atan2(e[1], e[0]) / (2 * Math.PI) + 1) % 1;
  return [ra * 24, Math.asin(clamp(e[2], -1, 1)) / DEG];
}

export interface Shot {
  yaw: number;
  pitch: number;
  alt: number;
  /** Vertical half-FOV tangent. */
  tanY: number;
  /** 1 on the ground (night sky, hills), 0 in space. */
  ground: number;
  hills: number;
  exposure: number;
  /** Chapter stars revealed, as a fraction. */
  reveal: number;
  /** Opacity of the 抬头 line. */
  look: number;
}

export function introTan(aspect: number) {
  return Math.max(0.56, 0.5 / aspect);
}

/** Camera and world state at time t of the opening; `tanC` is the constellation framing. */
export function at(t: number, aspect: number, tanC: number): Shot {
  const tan0 = introTan(aspect);
  const tilt = ease(clamp((t - T.tilt) / (T.lift - T.tilt)));
  const liftU = clamp((t - T.lift) / (T.turn - T.lift));
  const turn = ease(clamp((t - T.turn) / (T.end - T.turn)));
  const k = 5.2;
  const alt = ALT_FINAL * (Math.exp(k * liftU) - 1) / (Math.exp(k) - 1);
  const zen = 1.42;
  const limbPitch = -Math.acos(1 / (1 + ALT_FINAL)) + 0.17;
  let pitch = lerp(0.24, zen, tilt);
  pitch = lerp(pitch, limbPitch, ease(clamp((liftU - 0.08) / 0.82)));
  pitch = lerp(pitch, PITCH_C, turn);
  let yaw = lerp(-0.1, YAW_GC, smooth(0, T.lift, t));
  yaw = lerp(yaw, YAW_SUN, ease(clamp((liftU - 0.1) / 0.8)));
  yaw = lerp(yaw, YAW_C, turn);
  return {
    yaw,
    pitch,
    alt: Math.max(alt, 1e-5),
    tanY: lerp(lerp(tan0, tan0 * 1.08, liftU), tanC, turn),
    ground: Math.exp(-alt / 0.0035),
    hills: 1 - smooth(0, 0.0012, alt),
    exposure: smooth(0, 1.6, t) * lerp(0.7, 1, smooth(T.tilt, T.lift, t)),
    reveal: smooth(T.turn + 1.1, T.reveal, t),
    look: smooth(T.look, T.look + 0.3, t) * (1 - smooth(T.tilt + 0.4, T.tilt + 1.3, t)),
  };
}
