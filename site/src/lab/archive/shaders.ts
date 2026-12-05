// GLSL for the Glass Helix. Colours are written in display space (no tone mapping) except the
// high-tier MeshPhysicalMaterial slabs. Every shader shares the atmosphere() falloff: distance
// haze, darkness above the camera, and the faded mirror world below the floor (y < 0).

const ATMOS = /* glsl */ `
uniform float uTime;
uniform float uFog;
uniform float uDim;
float atmosphere(vec3 wp) {
  float d = distance(wp, cameraPosition);
  float f = exp(-d * uFog);
  f *= 1.0 - 0.85 * smoothstep(3.0, 20.0, wp.y - cameraPosition.y);
  if (wp.y < 0.0) f *= 0.8 * exp(wp.y * 0.18);
  return f;
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;

/** Instance transform with a uniform fallback, so one material serves the helix and the hero slab. */
const INSTANCE = /* glsl */ `
#ifdef USE_INSTANCING
attribute vec4 aSlab;
#define SLAB_MATRIX (modelMatrix * instanceMatrix)
#else
uniform vec4 uSlab;
#define SLAB_MATRIX modelMatrix
#endif
`;

const SLAB_STATE = /* glsl */ `
#ifdef USE_INSTANCING
  vS = aSlab;
#else
  vS = uSlab;
#endif
`;

// ---- Glass (medium / low tier): faked refraction ------------------------------------
// The archive wall pattern is evaluated analytically along the refracted and reflected rays,
// smoothed so it reads as a blurred background sample.
export const GLASS_VERT = /* glsl */ `
${INSTANCE}
varying vec3 vWP;
varying vec3 vN;
varying vec3 vP;
varying vec4 vS;
void main() {
  vec4 wp = SLAB_MATRIX * vec4(position, 1.0);
  vWP = wp.xyz;
  vN = normalize(mat3(SLAB_MATRIX) * normal);
  vP = position;
  ${SLAB_STATE}
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const GLASS_FRAG = /* glsl */ `
${ATMOS}
uniform vec2 uSize;
varying vec3 vWP;
varying vec3 vN;
varying vec3 vP;
varying vec4 vS;
float backdrop(vec3 dir) {
  float a = atan(dir.z, dir.x);
  float ribs = pow(abs(cos(a * 18.0)), 12.0);
  float top = smoothstep(0.35, 1.0, dir.y);
  float low = smoothstep(0.1, -0.5, dir.y);
  return ribs * 0.22 * (1.0 - low) + top * top * 1.6 + 0.04;
}
void main() {
  vec3 V = normalize(vWP - cameraPosition);
  vec3 N = normalize(vN);
  if (dot(N, V) > 0.0) N = -N;
  float ndv = clamp(dot(N, -V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  vec3 T = refract(V, N, 0.67);
  vec3 R = reflect(V, N);
  vec2 p = vP.xy / (uSize * 0.5);
  // Frosted border and a frosted lower band; the centre stays clear.
  float frame = max(smoothstep(0.86, 0.9, abs(p.x)), smoothstep(0.8, 0.86, abs(p.y)));
  float band = smoothstep(-0.52, -0.56, p.y) * 0.6;
  float frost = max(frame, band);
  float grain = hash12(floor(vP.xy * 380.0)) - 0.5;
  vec3 inner = mix(vec3(0.03, 0.045, 0.06), vec3(0.11, 0.15, 0.19), p.y * 0.5 + 0.5);
  vec3 col = inner;
  col += vec3(0.42, 0.55, 0.66) * backdrop(normalize(T + vec3(grain) * 0.04 * (1.0 + frost * 4.0))) * 0.35;
  col += vec3(0.78, 0.9, 1.0) * backdrop(R) * (0.18 + fres * 0.9);
  col += vec3(0.6, 0.7, 0.78) * frost * (0.12 + grain * 0.06);
  float key = pow(max(R.y, 0.0), 24.0);
  col += vec3(0.85, 0.95, 1.0) * key * 0.9;
  float real = vS.z;
  float vis = mix(0.22, 1.0, vS.y) * mix(0.62, 1.0, real);
  col *= vis * (1.0 + vS.x * 0.5);
  float alpha = (0.2 + fres * 0.55 + frost * 0.22 + key * 0.3) * mix(0.55, 1.0, vis);
  float f = atmosphere(vWP) * uDim;
  gl_FragColor = vec4(col * f, alpha * clamp(f * 1.4, 0.0, 1.0));
}
`;

// ---- Edge line: a crisp core with a soft halo, additive --------------------------------
export const EDGE_VERT = /* glsl */ `
${INSTANCE}
attribute float aE;
varying float vE;
varying vec3 vWP;
varying vec4 vS;
void main() {
  vec4 wp = SLAB_MATRIX * vec4(position, 1.0);
  vWP = wp.xyz;
  vE = aE;
  ${SLAB_STATE}
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const EDGE_FRAG = /* glsl */ `
${ATMOS}
uniform float uWidth;
varying float vE;
varying vec3 vWP;
varying vec4 vS;
void main() {
  float d = abs(vE) * uWidth;
  float core = smoothstep(0.011, 0.003, d);
  float halo = exp(-d * 34.0) * 0.32;
  float base = mix(0.28, 0.95, vS.z) * mix(0.18, 1.0, vS.y);
  float glow = base + vS.x * 1.6;
  vec3 col = mix(vec3(0.62, 0.83, 1.0), vec3(1.0), vS.x * 0.6) * (core + halo * (0.6 + vS.x * 1.5)) * glow;
  gl_FragColor = vec4(col * atmosphere(vWP) * uDim, 1.0);
}
`;

// ---- Text face from the atlas ------------------------------------------------------------
export const FACE_VERT = /* glsl */ `
${INSTANCE}
#ifdef USE_INSTANCING
attribute float aCell;
#else
uniform float uCellIndex;
#endif
uniform vec2 uGrid;
varying vec2 vUv;
varying vec2 vLocal;
varying vec3 vWP;
varying vec4 vS;
void main() {
#ifdef USE_INSTANCING
  float cell = aCell;
#else
  float cell = uCellIndex;
#endif
  vec2 c = vec2(mod(cell, uGrid.x), floor(cell / uGrid.x));
  vUv = vec2((c.x + uv.x) / uGrid.x, 1.0 - (c.y + 1.0 - uv.y) / uGrid.y);
  vLocal = uv;
  vec4 wp = SLAB_MATRIX * vec4(position, 1.0);
  vWP = wp.xyz;
  ${SLAB_STATE}
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const FACE_FRAG = /* glsl */ `
${ATMOS}
uniform sampler2D uAtlas;
uniform float uWipe;
varying vec2 vUv;
varying vec2 vLocal;
varying vec3 vWP;
varying vec4 vS;
void main() {
  vec4 t = texture2D(uAtlas, vUv);
  float vis = mix(0.16, 1.0, vS.y) * mix(0.6, 1.25, vS.z);
  vec3 col = t.rgb * vis * (1.0 + vS.x * 0.35);
  float f = atmosphere(vWP) * uDim;
  gl_FragColor = vec4(col * f, t.a * vis * clamp(f * 1.3, 0.0, 1.0));
}
`;

// ---- Hero slab face: frosted → clear decryption wipe -----------------------------------
export const HERO_FRAG = /* glsl */ `
${ATMOS}
uniform sampler2D uAtlas;
uniform float uWipe;
uniform float uKeep;
uniform vec2 uTexel;
uniform vec3 uGlint;
varying vec2 vUv;
varying vec2 vLocal;
varying vec3 vWP;
varying vec4 vS;
void main() {
  // Diagonal coordinate: 0 at the top-left corner, 1 at the bottom-right.
  float d = (vLocal.x + 1.0 - vLocal.y) * 0.5;
  float front = uWipe * 1.3 - 0.15;
  float clear = smoothstep(front + 0.012, front - 0.012, d);
  vec4 crisp = texture2D(uAtlas, vUv);
  vec4 blur = vec4(0.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785 + 0.3;
    blur += texture2D(uAtlas, vUv + vec2(cos(a), sin(a)) * uTexel * 9.0, 2.5);
  }
  blur /= 8.0;
  float grain = hash12(floor(vLocal * vec2(512.0, 352.0)) + floor(uTime * 20.0) * 7.0);
  vec3 frost = vec3(0.55, 0.64, 0.7) * 0.2 + blur.rgb * 0.62 + (grain - 0.5) * 0.06;
  float frostA = 0.5 + blur.a * 0.35;
  // Behind the wipe the HTML card takes over, so the face fades to a ghost (kept crisp above a phone sheet).
  vec3 col = mix(frost, crisp.rgb * mix(0.16, 1.0, uKeep), clear);
  float alpha = mix(frostA, mix(0.06 + crisp.a * 0.12, 0.1 + crisp.a * 0.9, uKeep), clear);
  float live = step(0.001, uWipe) * (1.0 - step(0.999, uWipe));
  float edge = exp(-abs(d - front) * 80.0) * live;
  float spark = step(0.985, hash12(floor(vLocal * vec2(260.0, 180.0)) + floor(uTime * 30.0))) * exp(-abs(d - front) * 30.0) * live;
  col += vec3(0.7, 0.92, 1.0) * edge * 1.4 + vec3(1.0) * spark;
  alpha = max(alpha, edge * 0.9);
  // Specular glint under the pointer (xy in face uv, z strength): a soft spot and a diagonal streak.
  vec2 g = (vLocal - uGlint.xy) * vec2(1.45, 1.0);
  float gl = (exp(-dot(g, g) * 16.0) * 0.5 + exp(-abs(g.x * 0.7 + g.y) * 34.0) * exp(-dot(g, g) * 2.5) * 0.4) * uGlint.z;
  col += vec3(0.85, 0.95, 1.0) * gl;
  alpha = max(alpha, gl * 0.75);
  gl_FragColor = vec4(col, alpha * vS.y);
}
`;

// ---- Floor: engraved stone with a light pool; partly transparent over the mirror world -----
export const FLOOR_VERT = /* glsl */ `
varying vec3 vWP;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const FLOOR_FRAG = /* glsl */ `
${ATMOS}
varying vec3 vWP;
void main() {
  float r = length(vWP.xz);
  float a = atan(vWP.z, vWP.x);
  float rings = 1.0 - smoothstep(0.0, fwidth(r) * 1.5, abs(fract(r / 2.0 + 0.5) - 0.5) * 2.0);
  float spokes = 1.0 - smoothstep(0.0, fwidth(a * 24.0 / 3.14159) * 1.5, abs(fract(a * 24.0 / 3.14159) - 0.5) * 2.0);
  float grid = max(rings, spokes * smoothstep(7.0, 9.0, r)) * exp(-r * 0.045);
  float pool = exp(-r * r / 70.0);
  vec3 col = vec3(0.012, 0.015, 0.019) + vec3(0.32, 0.42, 0.52) * pool * 0.16 + vec3(0.5, 0.65, 0.78) * grid * 0.075;
  float ring = exp(-abs(r - 6.0) * 6.0) * 0.08;
  col += vec3(0.6, 0.85, 1.0) * ring;
  vec3 V = normalize(vWP - cameraPosition);
  float alpha = mix(0.42, 0.96, smoothstep(6.0, 40.0, r)) * (1.0 - 0.2 * pow(1.0 - abs(V.y), 4.0));
  float f = exp(-distance(vWP, cameraPosition) * uFog * 0.8);
  col *= f * uDim;
  gl_FragColor = vec4(col, alpha);
}
`;

// ---- Archive wall: a distant ring of ribs and floors with faint lit shelves ----------------
export const WALL_FRAG = /* glsl */ `
${ATMOS}
varying vec3 vWP;
void main() {
  float a = atan(vWP.z, vWP.x);
  float ribs = pow(abs(cos(a * 18.0)), 60.0);
  float floors = smoothstep(0.94, 1.0, cos(vWP.y * 6.2832 / 6.0));
  vec2 cell = vec2(floor(a * 70.0), floor(vWP.y / 1.5));
  float lit = step(0.93, hash12(cell)) * (0.6 + 0.4 * sin(uTime * 0.4 + hash12(cell + 3.1) * 40.0));
  float light = exp(-max(vWP.y - 6.0, 0.0) * 0.035) * (vWP.y < -1.0 ? 0.25 : 1.0);
  vec3 col = vec3(0.012, 0.016, 0.02);
  col += vec3(0.3, 0.38, 0.46) * (ribs * 0.14 + floors * 0.07) * light;
  col += vec3(0.55, 0.75, 0.9) * lit * 0.09 * light;
  float f = exp(-distance(vWP, cameraPosition) * uFog * 0.55);
  gl_FragColor = vec4(col * f * uDim, 1.0);
}
`;

// ---- Light shafts from above: open cones, soft at their silhouettes ------------------------
export const SHAFT_VERT = /* glsl */ `
varying vec3 vWP;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const SHAFT_FRAG = /* glsl */ `
${ATMOS}
uniform float uStrength;
varying vec3 vWP;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec3 V = normalize(cameraPosition - vWP);
  float facing = pow(abs(dot(normalize(vN), V)), 2.0);
  float streak = 0.6 + 0.4 * sin(vUv.x * 62.83 + uTime * 0.15) * sin(vUv.x * 25.13 - uTime * 0.11 + vUv.y * 3.0);
  float fall = smoothstep(0.0, 0.25, vUv.y) * (0.35 + 0.65 * vUv.y);
  float a = facing * streak * fall * uStrength;
  gl_FragColor = vec4(vec3(0.55, 0.7, 0.85) * a * uDim, 1.0);
}
`;

// ---- Dust motes drifting through the shafts ---------------------------------------------
export const DUST_VERT = /* glsl */ `
uniform float uTime;
uniform float uScale;
attribute float aSeed;
varying float vA;
void main() {
  vec3 p = position;
  p.y = mod(p.y + uTime * (0.08 + aSeed * 0.12), 40.0);
  p.x += sin(uTime * 0.2 + aSeed * 40.0) * 0.4;
  p.z += cos(uTime * 0.17 + aSeed * 30.0) * 0.4;
  vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float r = length(p.xz);
  vA = (0.25 + 0.75 * exp(-r * r / 40.0)) * smoothstep(40.0, 30.0, p.y) * smoothstep(0.0, 2.0, p.y) * (0.5 + 0.5 * sin(uTime * 1.3 + aSeed * 60.0));
  gl_PointSize = uScale * (0.025 + aSeed * 0.03) / -mv.z;
}
`;

export const DUST_FRAG = /* glsl */ `
uniform float uDim;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d) * vA;
  gl_FragColor = vec4(vec3(0.75, 0.88, 1.0) * a * 0.8 * uDim, 1.0);
}
`;

// ---- Spine and rails: plain glowing lines ---------------------------------------------
export const GLOW_FRAG = /* glsl */ `
${ATMOS}
uniform vec3 uColor;
varying vec3 vWP;
void main() {
  gl_FragColor = vec4(uColor * atmosphere(vWP) * uDim, 1.0);
}
`;
