// GLSL for the galaxy map. Plane coordinates are (x, y) with z up; the camera looks down at a tilt.

const HEAD = '#version 300 es\nprecision highp float;\n';

/** Territory field: gaussian splats summed into 8 faction channels (two RGBA targets). */
export const SPLAT_VS = `${HEAD}
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aInst; // x, y, sigma, strength
layout(location=2) in float aFac;
uniform float uExt;
out vec2 vC;
flat out int vF;
out float vS;
void main() {
  vC = aCorner;
  vF = int(aFac + 0.5);
  vS = aInst.w;
  gl_Position = vec4((aInst.xy + aCorner * aInst.z * 3.0) / uExt, 0.0, 1.0);
}`;

export const SPLAT_FS = `${HEAD}
in vec2 vC;
flat in int vF;
in float vS;
layout(location=0) out vec4 o0;
layout(location=1) out vec4 o1;
void main() {
  float g = exp(-4.5 * dot(vC, vC)) * vS;
  vec4 v = vec4(0.0);
  v[vF - (vF / 4) * 4] = g;
  if (vF < 4) { o0 = v; o1 = vec4(0.0); } else { o0 = vec4(0.0); o1 = v; }
}`;

/** The disc: core glow, survey grid, territory fills and live borders. Premultiplied output. */
export const DISC_VS = `${HEAD}
layout(location=0) in vec2 aCorner;
uniform mat4 uVP;
uniform float uExt;
out vec2 vP;
void main() {
  vP = aCorner * uExt;
  gl_Position = uVP * vec4(vP, 0.0, 1.0);
}`;

export const DISC_FS = `${HEAD}
in vec2 vP;
out vec4 o;
uniform sampler2D uF0, uF1;
uniform vec3 uCol[8];
uniform float uExt, uTime, uOpen, uFill, uBorder, uGrid;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y);
}
float line(float v, float w) {
  return 1.0 - smoothstep(0.0, w, abs(v) / (fwidth(v) + 1e-6));
}
void main() {
  vec2 uv = vP / (2.0 * uExt) + 0.5;
  vec4 a = texture(uF0, uv), b = texture(uF1, uv);
  float v[8] = float[8](a.x, a.y, a.z, a.w, b.x, b.y, b.z, b.w);
  float t1 = 0.0, t2 = 0.0;
  int i1 = 0;
  for (int i = 0; i < 8; i++) {
    float x = v[i];
    if (x > t1) { t2 = t1; t1 = x; i1 = i; } else if (x > t2) t2 = x;
  }
  float r = length(vP);
  float ang = atan(vP.y, vP.x);

  vec3 col = vec3(1.0, 0.8, 0.55) * (exp(-r * r * 110.0) * 1.3 + exp(-r * 7.5) * 0.2);
  col += vec3(0.3, 0.42, 0.85) * exp(-r * 2.4) * 0.05;
  col *= uOpen;

  // Survey grid: faint rings every 0.25 and spokes every 30 degrees.
  float rings = line(fract(r * 4.0 + 0.5) - 0.5, 1.0);
  float spokes = line(fract(ang / 0.5236 + 0.5) - 0.5, 1.0) * smoothstep(0.12, 0.3, r);
  float grid = max(rings, spokes * 0.6) * smoothstep(1.32, 1.0, r) * uGrid;
  col += vec3(0.45, 0.65, 1.0) * grid * 0.045;

  // Neighbouring claims pool their strength, so two territories that nearly touch merge into one
  // region split by a single shared border (each side drawn in its own colour) instead of two edges.
  const float T = 0.26;
  float sv = t1 + 0.7 * t2;
  float fw = fwidth(sv) + 1e-6;
  float inside = smoothstep(T - fw, T + fw, sv);
  float edge = 1.0 - smoothstep(0.0, 1.5, abs(sv - T) / fw);
  float d12 = t1 - t2;
  float contact = (1.0 - smoothstep(0.0, 2.2, d12 / (fwidth(d12) + 1e-6))) * smoothstep(T, T + 2.0 * fw, sv) * step(0.02, t2);
  float shimmer = 0.6 + 0.4 * sin(uTime * 1.6 + vn(vP * 26.0 + vec2(uTime * 0.25, 0.0)) * 7.0 + ang * 4.0);
  float spark = pow(vn(vec2(ang * 40.0 - uTime * 2.0, r * 30.0)), 6.0) * 2.0;
  float reveal = smoothstep(0.0, 0.04, uBorder * 1.05 - fract(ang / 6.28318 + 0.25));
  float glint = reveal * (shimmer + spark);
  float ln = max(edge, contact) * glint;
  vec3 fc = uCol[i1];
  float fill = inside * (0.05 + 0.2 * exp(-(sv - T) * 9.0)) * uFill;
  // Hatched interior, like a printed map, very faint.
  float hv = (vP.x + vP.y) * 90.0;
  float hw = fwidth(hv);
  fill += inside * uFill * 0.035 * step(0.5, fract(hv)) * smoothstep(0.03, 0.12, hw) * smoothstep(0.9, 0.5, hw);
  // Outer edges glow pale; a shared border keeps each side in its owner's full colour.
  float cl = contact * glint;
  col += fc * fill + (fc * 1.1 + 0.3) * edge * glint * (1.0 - contact) + fc * 1.7 * cl;
  o = vec4(col, min(1.0, fill * 0.9 + ln * 0.4));
}`;

/** Dust, stars and dark lanes (static buffer). */
export const DUST_VS = `${HEAD}
layout(location=0) in vec4 aP; // x, y, z, world size
layout(location=1) in vec4 aC; // rgb, seed
uniform mat4 uVP;
uniform float uPx, uOpen, uTime, uMaxPx, uDpr;
out vec3 vC;
out float vA;
void main() {
  vec3 p = aP.xyz;
  float r = length(p.xy);
  float k = 1.0 - uOpen;
  float ang = k * k * (1.6 + 1.1 / (r + 0.12));
  float s = 1.0 + k * k * 1.4;
  float ca = cos(ang), sa = sin(ang);
  p.xy = mat2(ca, sa, -sa, ca) * p.xy * s;
  p.z *= 1.0 + k * 3.0;
  vec4 c = uVP * vec4(p, 1.0);
  gl_Position = c;
  float px = aP.w * uPx / max(c.w, 1e-4);
  float a = 1.0;
  // Stars stay crisp points when the camera comes close; only haze grows with zoom.
  float cap = 2.8 * uDpr;
  if (aP.w < 0.008 && px > cap) { a = min(1.6, sqrt(px / cap)); px = cap; }
  if (px < 1.4) { a = px / 1.4; px = 1.4; }
  a *= smoothstep(uMaxPx, uMaxPx * 0.4, px);
  gl_PointSize = min(px, uMaxPx);
  float tw = 0.85 + 0.15 * sin(uTime * (1.0 + aC.w * 3.0) + aC.w * 50.0);
  vA = a * tw * smoothstep(aC.w * 0.5, aC.w * 0.5 + 0.5, uOpen) * step(0.0, c.w);
  vC = aC.rgb;
}`;

export const DUST_FS = `${HEAD}
in vec3 vC;
in float vA;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float g = exp(-dot(q, q) * 4.0) * vA;
  o = vec4(vC * g, g * vC.r);
}`;

/** Hyperlanes: GL_LINES with a light pulse travelling along them. */
export const LANE_VS = `${HEAD}
layout(location=0) in vec4 aP; // x, y, t along the lane, seed
layout(location=1) in vec4 aC; // rgb, alpha
uniform mat4 uVP;
out vec4 vC;
out float vT;
out float vS;
void main() {
  gl_Position = uVP * vec4(aP.xy, 0.002, 1.0);
  vC = aC;
  vT = aP.z;
  vS = aP.w;
}`;

export const LANE_FS = `${HEAD}
in vec4 vC;
in float vT;
in float vS;
out vec4 o;
uniform float uTime;
void main() {
  float pulse = smoothstep(0.85, 1.0, fract(vT - uTime * 0.25 + vS)) * 1.6;
  o = vec4(vC.rgb * vC.a * (0.55 + pulse), 0.0);
}`;

/** Rings lying on the plane: colonisation waves, orbits, the selection reticle. */
export const RING_VS = `${HEAD}
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aI; // x, y, radius, width (px)
layout(location=2) in vec4 aC; // rgb, alpha
layout(location=3) in float aDash;
uniform mat4 uVP;
out vec2 vQ;
out vec4 vC;
out float vW;
out float vD;
void main() {
  vQ = aCorner * 1.2;
  vC = aC;
  vW = aI.w;
  vD = aDash;
  gl_Position = uVP * vec4(aI.xy + vQ * aI.z, 0.003, 1.0);
}`;

export const RING_FS = `${HEAD}
in vec2 vQ;
in vec4 vC;
in float vW;
in float vD;
out vec4 o;
uniform float uTime;
void main() {
  float d = length(vQ);
  float a = 1.0 - smoothstep(0.0, vW, abs(d - 1.0) / (fwidth(d) + 1e-6));
  a += (1.0 - smoothstep(0.0, vW * 6.0, abs(d - 1.0) / (fwidth(d) + 1e-6))) * 0.25;
  if (vD > 0.0) a *= step(0.0, sin(atan(vQ.y, vQ.x) * vD + uTime * 0.6));
  o = vec4(vC.rgb * vC.a * a, 0.0);
}`;

/** Systems (glints) and planets (lit spheres). */
export const SYS_VS = `${HEAD}
layout(location=0) in vec4 aP; // x, y, z, size (px for stars, world radius for planets)
layout(location=1) in vec4 aC; // rgb, alpha
layout(location=2) in vec2 aK; // kind (0 star, 1 planet), flash or light angle
uniform mat4 uVP;
uniform float uPx, uDpr;
out vec4 vC;
out vec2 vK;
void main() {
  vec4 c = uVP * vec4(aP.xyz, 1.0);
  gl_Position = c;
  float px = aK.x > 0.5 ? max(3.0 * uDpr, aP.w * uPx / max(c.w, 1e-4) * 2.0) : aP.w * uDpr * (1.0 + aK.y * 1.8);
  gl_PointSize = min(px, 256.0);
  vC = aC;
  vK = aK;
}`;

export const SYS_FS = `${HEAD}
in vec4 vC;
in vec2 vK;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  q.y = -q.y;
  float d2 = dot(q, q);
  if (vK.x > 0.5) {
    if (d2 > 1.0) discard;
    vec3 n = vec3(q, sqrt(1.0 - d2));
    vec3 l = normalize(vec3(cos(vK.y), sin(vK.y), 0.35));
    float diff = max(dot(n, l), 0.0);
    float band = 0.85 + 0.15 * sin(q.y * 14.0 + q.x * 2.0);
    float rim = pow(1.0 - n.z, 3.0) * max(dot(normalize(q + 1e-4), l.xy), 0.0);
    vec3 c = vC.rgb * (0.03 + diff * band) + vC.rgb * rim * 0.8;
    float edge = smoothstep(1.0, 0.92, d2);
    o = vec4(c * edge * vC.a, edge * vC.a);
    return;
  }
  float core = exp(-d2 * 40.0);
  float halo = exp(-d2 * 7.0) * 0.4;
  float spike = exp(-abs(q.x) * 45.0) * exp(-abs(q.y) * 3.2) + exp(-abs(q.y) * 45.0) * exp(-abs(q.x) * 3.2);
  float fl = vK.y;
  vec3 c = vC.rgb * (halo + spike * 0.55) + vec3(1.0) * core * 1.2 + vC.rgb * fl * exp(-d2 * 2.5) * 1.6;
  o = vec4(c * vC.a, 0.0);
}`;
