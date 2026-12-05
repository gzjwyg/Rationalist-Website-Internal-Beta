// GLSL for the starfield. All imagery is generated here: no textures are loaded.

const NOISE = /* glsl */ `
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), u.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), u.x), u.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), u.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), u.x), u.y),
    u.z);
}
float fbm(vec3 p, int oct) {
  float a = 0.5, s = 0.0, n = 0.0;
  for (int i = 0; i < 7; i++) {
    if (i >= oct) break;
    s += a * vnoise(p);
    n += a;
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s / n;
}
`;

export const QUAD_VS = /* glsl */ `#version 300 es
in vec2 aPos;
out vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/**
 * Milky Way, baked once into an equirectangular texture in galactic coordinates
 * (longitude across, latitude ±B down). Stored as sqrt(colour / 2) for precision in the darks.
 */
export const MW_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vNdc;
uniform float uB;
uniform vec4 uRect;
out vec4 o;
${NOISE}
// Ridged noise: bright along the zero set of the noise, so thin curving lines.
float ridge(vec3 p) { return 1.0 - abs(2.0 * vnoise(p) - 1.0); }
// Branching filaments: each octave's ridges only survive near the coarser octave's ridges.
float filaments(vec3 p, float sharp) {
  float s = 0.0, w = 1.0, amp = 0.6;
  for (int i = 0; i < 4; i++) {
    float r = pow(ridge(p), sharp);
    s += amp * r * w;
    w = clamp(r * 1.6, 0.0, 1.0);
    p = p * 2.07 + vec3(3.1, 1.7, 5.3);
    amp *= 0.62;
  }
  return s;
}
void main() {
  vec2 uv = uRect.xy + (vNdc * 0.5 + 0.5) * uRect.zw;
  float L = (uv.x - 0.5) * 6.2831853;
  float B = (uv.y * 2.0 - 1.0) * uB;
  vec3 p = vec3(cos(B) * cos(L), cos(B) * sin(L), sin(B));
  vec3 w = vec3(fbm(p * 2.0 + 1.3, 4), fbm(p * 2.0 + 7.1, 4), fbm(p * 2.0 + 3.7, 4)) - 0.5;
  vec3 q = p + w * 0.14;
  float bul = exp(-L * L / 0.32);
  float bw = B + (fbm(p * 1.6 + 11.0, 3) - 0.5) * 0.06;
  float wid = 0.092 + 0.11 * bul;
  float disk = exp(-0.5 * bw * bw / (wid * wid));
  float lon = 0.32 + 0.68 * pow(0.5 + 0.5 * cos(L), 1.6);
  // Star clouds: broad brightness, then granular mottling at several scales.
  float n1 = fbm(q * 4.0, 5);
  float n2 = fbm(q * 12.0, 4);
  float n3 = fbm(q * 34.0, 3);
  float n4 = vnoise(q * 140.0);
  float clouds = disk * lon * (0.1 + 1.3 * smoothstep(0.34, 0.8, n1)) * (0.45 + 1.0 * n2 * n2) * (0.55 + 0.9 * n3) * (0.75 + 0.5 * n4);
  float core = exp(-(L * L / 0.05 + bw * bw / 0.018));
  float spine = exp(-0.5 * bw * bw / (wid * wid * 0.22));
  float thick = exp(-abs(bw) / (0.13 + 0.12 * bul)) * 0.14 * lon * (0.7 + 0.6 * n1);
  float glow = clouds * (1.0 + 0.5 * spine) + thick + 1.1 * core * (0.45 + 0.9 * n1 * n2);

  // Dust, as optical depth. Features are stretched along the plane, warped twice for wisps.
  vec3 qa = vec3(q.xy, q.z * 1.9);
  vec3 qw = qa + (vec3(fbm(qa * 9.0 + 2.0, 3), fbm(qa * 9.0 + 5.0, 3), fbm(qa * 9.0 + 8.0, 3)) - 0.5) * 0.055;
  // The Great Rift: a lane that wanders along the plane, built from strands, not blobs.
  float laneC = bw + 0.014 + 0.06 * (fbm(p * 1.4 + 17.0, 3) - 0.5) + 0.012 * sin(L * 5.0);
  float lane = exp(-0.5 * pow(laneC / (0.03 + 0.05 * bul), 2.0)) * smoothstep(0.3, 0.6, fbm(p * 2.2 + 21.0, 4));
  // Strand width varies: soft wide fibres in places, hairlines in others.
  float sharp = mix(2.5, 7.0, fbm(q * 5.0 + 50.0, 2));
  float strands = filaments(qw * 7.0 + 4.0, sharp);
  float wisps = filaments(qw * 17.0 + 9.0, sharp + 1.5);
  float fine = pow(ridge(qw * 46.0 + 1.0), 8.0);
  float opac = 0.25 + 1.0 * smoothstep(0.3, 0.75, fbm(q * 6.0 + 30.0, 3));
  // Wisps only where a coarse mask allows (patchy, as in photographs), and seldom over the bulge.
  float cov = smoothstep(0.44, 0.68, fbm(q * 3.2 + 40.0, 3)) * (1.0 - 0.75 * core);
  float env = smoothstep(0.0, 0.25, disk + 0.6 * lane) * max(cov, 0.6 * lane);
  float blot = lane * smoothstep(0.42, 0.72, fbm(qw * 9.0 + 60.0, 4));
  float tau = lane * (0.3 + 1.9 * strands) * opac + 0.9 * blot
            + env * (1.5 * wisps * smoothstep(0.15, 0.6, strands) + 0.6 * fine * smoothstep(0.2, 0.7, wisps)) * opac
            + 0.35 * disk * smoothstep(0.5, 0.78, fbm(qa * 3.0 + 12.0, 4));
  // Dust reddens what it does not block: blue goes first.
  vec3 ext = exp(-tau * vec3(1.35, 1.6, 2.0));
  vec3 cool = vec3(0.66, 0.74, 1.0), warm = vec3(1.0, 0.8, 0.58);
  vec3 col = mix(cool, warm, clamp(core * 1.6 + bul * 0.35 + spine * 0.32, 0.0, 1.0)) * glow * ext;
  col += vec3(0.95, 0.3, 0.4) * 0.06 * disk * lon * pow(smoothstep(0.6, 0.92, fbm(q * 19.0 + 9.0, 3)), 2.0) * ext.b;
  // Alpha: dust transmission, so background stars dim behind the lanes too.
  o = vec4(sqrt(clamp(col * 0.5, 0.0, 1.0)), exp(-tau * 1.5));
}`;

/** Sky, ground, planet, atmosphere and sun. Alpha carries the transmittance the stars are drawn through. */
export const SKY_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat3 uCam;
uniform vec2 uTan;
uniform vec2 uRes;
uniform float uAlt, uGround, uHills, uExp, uTime, uMWGain, uB;
uniform vec3 uSun;
uniform mat3 uLoc2Gal;
uniform sampler2D uMW;
out vec4 o;
${NOISE}
float ring(float az, float f, float s) { return vnoise(vec3(cos(az) * f + s, sin(az) * f, s)); }
void main() {
  vec3 d = normalize(uCam * vec3(vNdc * uTan, -1.0));
  float px = 2.0 * uTan.y / uRes.y;

  // Milky Way from the baked texture.
  vec3 g = uLoc2Gal * d;
  float b = asin(clamp(g.z, -1.0, 1.0));
  vec3 mw = vec3(0.0);
  if (abs(b) < uB) {
    vec2 uv = vec2(atan(g.y, g.x) / 6.2831853 + 0.5, b / (2.0 * uB) + 0.5);
    vec3 s = textureLod(uMW, uv, 0.0).rgb;
    mw = s * s * 2.0 * smoothstep(uB, uB - 0.25, abs(b));
    // Unresolved stars: sparse specks at pixel scale, riding on the glow.
    float gr = hash13(floor(g / px * 0.75));
    mw *= 0.7 + 0.6 * gr + 5.0 * pow(gr, 30.0);
  }

  // Planet (radius 1) seen from altitude uAlt.
  vec3 org = vec3(0.0, 1.0 + uAlt, 0.0);
  float bb = dot(org, d);
  float disc = bb * bb - (dot(org, org) - 1.0);
  bool hit = disc > 0.0 && -bb - sqrt(max(disc, 0.0)) > 0.0;
  float tc = max(-bb, 0.0);
  vec3 pc = org + d * tc;
  float rc = length(pc);
  float h = rc - 1.0;

  // ---- Space view: limb, atmosphere, night lights, dawn ----
  const float Hs = 0.011;
  float muT = dot(pc / rc, uSun);
  float day = smoothstep(-0.12, 0.3, muT);
  float twi = exp(-pow((muT + 0.03) / 0.13, 2.0));
  float fwd = pow(max(dot(d, uSun), 0.0), 6.0);
  float dens = hit ? exp(-(1.0 - rc) / (Hs * 0.35)) : exp(-h / Hs);
  float low = exp(-max(h, 0.0) / (Hs * 0.45));
  vec3 airCol = vec3(0.22, 0.48, 1.0) * day * (0.5 + 0.5 * (1.0 - low))
              + vec3(1.0, 0.42, 0.13) * twi * (0.25 + 1.3 * low)
              + vec3(0.25, 0.5, 1.0) * twi * (1.0 - low) * 0.9
              + vec3(0.9, 0.62, 0.35) * fwd * 2.0 * (day + twi);
  vec3 space = airCol * dens * (0.55 + 2.2 * fwd);
  float alphaSpace = hit ? 0.0 : 1.0 - clamp(dens * (day + twi) * 0.9, 0.0, 0.85);
  if (hit) {
    vec3 p = org + d * (-bb - sqrt(disc));
    vec3 n = normalize(p);
    float ndl = dot(n, uSun);
    float land = smoothstep(0.47, 0.53, fbm(n * 2.6 + 5.0, 5));
    float cloud = smoothstep(0.5, 0.75, fbm(n * 7.0 + 2.0, 5));
    vec3 surf = mix(vec3(0.015, 0.04, 0.1), vec3(0.09, 0.08, 0.06), land);
    surf = mix(surf, vec3(0.75), cloud * 0.8);
    vec3 lit = surf * max(ndl, 0.0) * 1.4 + vec3(1.0, 0.35, 0.1) * surf * exp(-pow(ndl / 0.06, 2.0)) * 0.8;
    // City lights on the night side: sparse points, clustered by a coarse mask.
    float night = smoothstep(0.02, -0.12, ndl);
    float cluster = smoothstep(0.5, 0.68, fbm(n * 9.0 + 3.0, 4)) * land;
    vec3 cp = n * 150.0;
    vec3 cell = floor(cp);
    vec3 pt = cell + hash33(cell) * 0.8 + 0.1;
    float on = step(0.55, hash13(cell + 7.0));
    float city = on * exp(-dot(cp - pt, cp - pt) * 60.0) * (0.4 + 2.0 * hash13(cell + 3.0));
    vec3 cp2 = n * 420.0;
    vec3 cell2 = floor(cp2);
    vec3 pt2 = cell2 + hash33(cell2);
    float city2 = step(0.7, hash13(cell2)) * exp(-dot(cp2 - pt2, cp2 - pt2) * 20.0);
    vec3 lights = vec3(1.0, 0.68, 0.32) * (city + city2 * 0.7) * cluster * night * (1.0 - cloud * 0.7) * 0.9;
    space += lit + lights * (1.0 - dens * 0.5) + vec3(0.004, 0.006, 0.012);
  }
  // The sun: occluded by the planet, flaring at the limb.
  vec3 so = org;
  float tS = max(-dot(so, uSun), 0.0);
  float hS = length(so + uSun * tS) - 1.0;
  float sunVis = smoothstep(-0.0015, 0.004, hS);
  float ang = acos(clamp(dot(d, uSun), -1.0, 1.0));
  vec3 sun = vec3(1.0, 0.86, 0.68) * sunVis * (smoothstep(0.0065, 0.005, ang) * 30.0 * (hit ? 0.0 : 1.0)
            + exp(-ang * 45.0) * 2.5 + exp(-ang * 7.0) * 0.18);

  // ---- Ground view: night sky, airglow, hills ----
  float el = asin(clamp(d.y, -1.0, 1.0));
  float az = atan(d.x, -d.z);
  float far = (0.028 + 0.05 * ring(az, 5.0, 3.0) + 0.012 * ring(az, 17.0, 8.0)) * uHills;
  float near = (0.012 + 0.04 * ring(az, 2.2, 1.0) + 0.006 * ring(az, 9.0, 5.0)) * uHills;
  float airm = 1.0 / (max(d.y, 0.0) + 0.04);
  float ext = exp(-0.09 * (airm - 1.0));
  float hz = exp(-max(el, 0.0) / 0.1);
  float dA = abs(mod(az + 0.85 + 3.14159, 6.28318) - 3.14159);
  vec3 sky = vec3(0.0035, 0.005, 0.011) + vec3(0.016, 0.02, 0.03) * hz
           + vec3(0.9, 0.5, 0.24) * 0.05 * exp(-max(el, 0.0) / 0.07) * exp(-dA * dA / 0.25)
           + vec3(0.06, 0.2, 0.08) * 0.08 * exp(-pow((el - 0.16) / 0.08, 2.0)) * (0.6 + 0.8 * vnoise(vec3(az * 4.0, el * 14.0, uTime * 0.02)));
  float mFar = smoothstep(far + px, far - px, el);
  float mNear = smoothstep(near + px, near - px, el);
  vec3 groundCol = mix(sky, sky * 0.42 + vec3(0.002, 0.0025, 0.004), mFar);
  groundCol = mix(groundCol, vec3(0.0012, 0.0014, 0.002), mNear);
  float solid = max(mFar, hit ? 1.0 : 0.0);
  if (hit) groundCol = vec3(0.0012, 0.0014, 0.002);
  float alphaGround = (1.0 - solid) * ext;

  float a = mix(alphaSpace, alphaGround, uGround);
  vec3 col = mix(space, groundCol, uGround) + mw * uMWGain * a + sun * (1.0 - uGround);
  o = vec4(col * uExp, a);
}`;

/** Background stars as points, in the galactic frame. */
export const STAR_VS = /* glsl */ `#version 300 es
in vec3 aDir;
in vec2 aFlux;
in vec3 aCol;
uniform mat4 uVP;
uniform mat3 uGal2Loc;
uniform float uGain, uTime, uAtmo, uDpr, uMaxSize, uB;
uniform sampler2D uMW;
out vec3 vCol;
out float vE;
out float vSize;
void main() {
  vec3 d = uGal2Loc * aDir;
  gl_Position = uVP * vec4(d, 1.0);
  float s = aFlux.y;
  // Scintillation: strong low in the sky, nearly steady at the zenith, gone in space.
  float amp = uAtmo * (0.06 + 0.75 * (1.0 - smoothstep(0.0, 0.55, d.y)));
  float tw = 1.0 + amp * sin(uTime * (9.0 + s * 13.0) + s * 61.0) * sin(uTime * (4.3 + s * 7.0) + s * 17.0);
  float e = aFlux.x * uGain * max(tw, 0.0);
  // Distant (faint) stars sit behind the Milky Way's dust; the bright ones are near and unaffected.
  float b = asin(clamp(aDir.z, -1.0, 1.0));
  if (abs(b) < uB) {
    float tr = textureLod(uMW, vec2(atan(aDir.y, aDir.x) / 6.2831853 + 0.5, b / (2.0 * uB) + 0.5), 0.0).a;
    e *= mix(tr * tr, 1.0, smoothstep(1.5, 40.0, aFlux.x));
  }
  vE = e;
  vec3 tc = vec3(1.0 + amp * 0.35 * sin(uTime * 11.0 + s * 40.0), 1.0, 1.0 - amp * 0.35 * sin(uTime * 11.0 + s * 40.0));
  vCol = aCol * tc;
  float size = (2.6 + 3.2 * max(log2(e), 0.0)) * uDpr;
  vSize = min(size, uMaxSize);
  gl_PointSize = vSize;
}`;

export const STAR_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vCol;
in float vE;
in float vSize;
uniform float uDpr;
out vec4 o;
void main() {
  float r = length(gl_PointCoord - 0.5) * vSize / uDpr;
  float core = min(vE, 2.5) * exp(-r * r / 0.9);
  float halo = vE > 1.0 ? 0.05 * sqrt(vE) * exp(-r / 1.6) : 0.0;
  float edge = smoothstep(vSize / uDpr * 0.5, vSize / uDpr * 0.3, r);
  o = vec4(vCol * (core + halo) * edge, 0.0);
}`;

/** The reader's path: a screen-space ribbon along the chapter spiral. */
export const PATH_VS = /* glsl */ `#version 300 es
in vec3 aDir;
in vec3 aNext;
in vec3 aSLS;
uniform mat4 uVP;
uniform vec2 uRes;
uniform float uLit, uRiver;
out float vS;
out float vSide;
out float vLit;
out float vW;
void main() {
  vec4 a = uVP * vec4(aDir, 1.0);
  vec4 b = uVP * vec4(aNext, 1.0);
  vec2 sa = a.xy / a.w * uRes, sb = b.xy / b.w * uRes;
  vec2 t = sb - sa;
  t = length(t) > 1e-4 ? normalize(t) : vec2(1.0, 0.0);
  vec2 n = vec2(-t.y, t.x);
  float side = aSLS.z;
  // The gold line grows chapter by chapter during the arrival.
  float lit = aSLS.y * smoothstep(aSLS.x - 0.05, aSLS.x + 0.6, uLit);
  float w = mix(3.0, 11.0, lit) + uRiver * 60.0;
  a.xy += n * side * w / uRes * a.w;
  gl_Position = a;
  vS = aSLS.x;
  vSide = side;
  vLit = lit;
  vW = w;
}`;

export const PATH_FS = /* glsl */ `#version 300 es
precision highp float;
in float vS;
in float vSide;
in float vLit;
in float vW;
uniform float uTime, uReveal, uDpr, uFade, uDots, uRiver;
out vec4 o;
float h21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  // x in units of the base ribbon half-width, so the river's wider glow keeps the line sharp.
  float px = vSide * vW;
  float x = px / mix(3.0, 11.0, vLit);
  float reveal = smoothstep(uReveal, uReveal - 1.5, vS);
  float dots = smoothstep(0.32, 0.0, abs(fract(vS * uDots) - 0.5)) * exp(-x * x * 3.0);
  vec3 dim = vec3(0.55, 0.66, 0.95) * dots * 0.075;
  float flow = 0.65 + 0.35 * sin(vS * 2.2 - uTime * 2.4);
  vec3 lit = vec3(1.0, 0.9, 0.74) * (exp(-x * x * 40.0) * 1.1 + exp(-x * x * 4.0) * 0.22) * flow;
  vec3 col = mix(dim, lit, vLit);
  if (uRiver > 0.5) {
    // The river: a faint glow and a sprinkle of tiny stars along the stream.
    vec2 g = vec2(vS * 9.0, px * 0.22);
    vec2 cell = floor(g), f = fract(g) - 0.5;
    float sp = step(0.86, h21(cell)) * exp(-dot(f, f) * 30.0) * exp(-px * px / 500.0) * (0.3 + 0.7 * h21(cell + 7.0));
    col += vec3(0.5, 0.6, 1.0) * (0.026 * exp(-px * px / 200.0) + 0.012 * exp(-px * px / 700.0)) + vec3(0.8, 0.86, 1.0) * sp * 0.35;
    col += vec3(1.0, 0.86, 0.66) * vLit * 0.05 * exp(-px * px / 300.0);
  }
  o = vec4(col * reveal * uFade, 0.0);
}`;

/** Chapter stars: brighter sprites with diffraction spikes, rings for the next stop and the selection. */
export const CH_VS = /* glsl */ `#version 300 es
in vec3 aDir;
in vec2 aIS;
uniform mat4 uVP;
uniform float uTime, uReveal, uHover, uSel, uDpr, uMaxSize, uGain, uLit, uSpike;
out vec4 vP;
out vec3 vCol;
out float vSize;
void main() {
  gl_Position = uVP * vec4(aDir, 1.0);
  float i = aIS.x, st = aIS.y;
  float on = smoothstep(i - 0.5, i + 1.5, uReveal);
  // Arrival: read stars wait as unread until the light reaches them, then flare; the next stop
  // (or CH-001 with no progress) wakes when the light arrives.
  float reached = step(i, uLit);
  float flare = reached * exp(-max(uLit - i, 0.0) * 2.2) * step(uLit, 1e3);
  if (st > 1.5 && st < 2.5 && reached < 0.5) st = 1.0;
  if (st > 2.5 && reached < 0.5) st = 1.0;
  float hov = i == uHover ? 1.0 : 0.0;
  float sel = i == uSel ? 1.0 : 0.0;
  float pulse = 0.5 + 0.5 * sin(uTime * 2.2);
  // core brightness, spike strength, ring radius (px), ring strength
  vec4 p = st > 2.5 ? vec4(2.2, 0.55, 9.0 + 5.0 * pulse, 0.7 - 0.4 * pulse)
         : st > 1.5 ? vec4(3.0, 0.32, 0.0, 0.0)
         : st > 0.5 ? vec4(1.8, 0.2, 0.0, 0.0)
         : vec4(0.95, 0.0, 0.0, 0.0);
  p.x *= uGain;
  p.y *= uSpike;
  p.x += flare * 3.0;
  p.y = max(p.y, flare * 0.7);
  p.x += hov * 1.2 + sel * 1.5;
  p.y = max(p.y, hov * 0.5);
  if (hov + sel > 0.0) p.zw = vec2(12.0 + sel * 3.0, 0.9);
  vP = p * vec4(on, on, 1.0, on);
  vCol = st > 1.5 && st < 2.5 ? vec3(1.0, 0.9, 0.74) : st > 2.5 ? vec3(0.86, 0.93, 1.0) : vec3(0.78, 0.86, 1.0);
  vSize = min(64.0 * uDpr, uMaxSize);
  gl_PointSize = vSize;
}`;

export const CH_FS = /* glsl */ `#version 300 es
precision highp float;
in vec4 vP;
in vec3 vCol;
in float vSize;
uniform float uDpr;
out vec4 o;
void main() {
  vec2 q = (gl_PointCoord - 0.5) * vSize / uDpr;
  float r = length(q);
  float core = vP.x * (exp(-r * r / 2.2) + 0.12 * exp(-r / 4.0));
  float spikes = vP.y * (exp(-abs(q.x) * 1.6) * exp(-abs(q.y) / 9.0) + exp(-abs(q.y) * 1.6) * exp(-abs(q.x) / 9.0));
  float ring = vP.z > 0.0 ? vP.w * exp(-pow((r - vP.z) / 0.8, 2.0)) : 0.0;
  float edge = smoothstep(32.0, 24.0, r);
  o = vec4((vCol * (core + spikes) + vec3(0.85, 0.92, 1.0) * ring) * edge, 0.0);
}`;

/** Final pass: exposure, tone map, the hold radiance with its figure of light, sun streak, grain. */
export const POST_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vNdc;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform vec2 uHoldAt;
uniform float uHold, uTime, uFade;
uniform vec3 uSunPx;
uniform vec4 uWarp;
uniform vec4 uMet;
uniform vec2 uMetI;
out vec4 o;
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float seg(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
// An abstract standing figure, arms slightly open; units are figure heights.
float figure(vec2 p) {
  p.x = abs(p.x);
  float d = length(p - vec2(0.0, 0.405)) - 0.058;
  d = smin(d, seg(p, vec2(0.0, 0.31), vec2(0.0, 0.08), 0.062, 0.045), 0.03);
  d = smin(d, seg(p, vec2(0.05, 0.3), vec2(0.155, 0.07), 0.026, 0.017), 0.03);
  d = smin(d, seg(p, vec2(0.03, 0.09), vec2(0.06, -0.38), 0.036, 0.02), 0.03);
  return d;
}
// Hyperspace: radial streaks (one per angular cell, three layers) and a tunnel of light.
vec3 hyperspace(vec2 frag, float m) {
  vec2 q = (frag - 0.5 * uRes) / m;
  float r = length(q) + 1e-4;
  float a = atan(q.y, q.x);
  float speed = uWarp.x;
  vec3 acc = vec3(0.0);
  for (int L = 0; L < 3; L++) {
    float fl = float(L);
    float cells = 120.0 + 90.0 * fl;
    float u = a / 6.2831853 * cells;
    float ci = floor(u);
    float h1 = hash12(vec2(ci, fl * 17.0 + 1.0));
    float h2 = hash12(vec2(ci, fl * 17.0 + 2.0));
    float h3 = hash12(vec2(ci, fl * 17.0 + 3.0));
    float z = fract(h2 + uWarp.z * (0.5 + 0.6 * h3) / (1.0 + fl * 0.6));
    float rh = 0.03 / max(1.0 - z, 0.03);
    float rt = rh / (1.0 + 3.2 * speed * (0.3 + h3));
    float off = (fract(u) - 0.5 - (h1 - 0.5) * 0.6) / cells * 6.2831853 * r * m;
    float w = 0.45 + 0.8 * z;
    float line = exp(-off * off / (w * w));
    float k = clamp((r - rt) / max(rh - rt, 1e-4), 0.0, 1.0);
    float along = step(rt, r) * step(r, rh) * k * k;
    float pt = exp(-pow((r - rh) * m / (w * 1.4), 2.0));
    float b = max(along, pt) * line * z * z * (h1 > 0.3 ? 1.0 : 0.3) * smoothstep(0.02, 0.2, r);
    // Blue-shifted: violet-blue tails, white-blue heads.
    vec3 tail = mix(vec3(0.25, 0.45, 1.0), vec3(0.55, 0.35, 1.0), h3);
    acc += b * mix(tail, vec3(0.9, 0.95, 1.0), k * k) * 1.6;
  }
  // Tunnel: fine luminous fibres along the flight direction, pulsing rings rushing outward.
  float lr = log(r);
  float fib = pow(0.5 + 0.5 * sin(a * 23.0 + 3.0 * sin(a * 5.0 + lr * 2.0)), 6.0) + 0.5 * pow(0.5 + 0.5 * sin(a * 41.0 - lr * 3.0), 10.0);
  float rings = 0.6 + 0.4 * sin(lr * 7.0 - uWarp.z * 11.0);
  float tube = smoothstep(0.05, 0.35, r) * exp(-r * 1.6);
  vec3 tun = mix(vec3(0.15, 0.32, 1.0), vec3(0.45, 0.3, 1.0), 0.5 + 0.5 * sin(a * 2.0 + lr)) * (fib * rings * 0.22 + 0.05) * tube * uWarp.y;
  vec3 core = vec3(0.7, 0.85, 1.0) * (exp(-r * r * 400.0) * 1.2 + exp(-r * 12.0) * 0.08) * uWarp.y;
  return acc * uWarp.w + tun + core;
}
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uRes;
  vec3 c = texture(uScene, uv).rgb;
  float m = min(uRes.x, uRes.y);
  float hold = uHold;
  c *= 1.0 + hold * 0.9;
  if (hold > 0.001) {
    vec2 q = (frag - uHoldAt) / m;
    float r = length(q);
    float a = atan(q.y, q.x);
    float grow = smoothstep(0.0, 1.0, hold);
    float rays = pow(0.5 + 0.5 * sin(a * 23.0 + 1.3 * sin(a * 7.0 + uTime * 0.3)) * sin(a * 37.0 - uTime * 0.2), 3.0);
    rays += 0.6 * pow(0.5 + 0.5 * sin(a * 11.0 + uTime * 0.15), 6.0);
    vec3 silver = vec3(0.9, 0.94, 1.0);
    vec3 glow = silver * (0.55 * exp(-r * r * 18.0 / (grow + 0.05)) + 0.035 / (r * 16.0 + 0.4));
    glow += silver * rays * exp(-r * (4.2 - 1.6 * grow)) * 0.2 * grow;
    float H = 0.36 * (0.86 + 0.14 * grow);
    float fd = figure((q + vec2(0.0, 0.02)) / H) * H;
    float fig = smoothstep(0.004, -0.002, fd) * 1.6 + exp(-max(fd, 0.0) * 70.0) * 0.9 + exp(-max(fd, 0.0) * 14.0) * 0.35;
    glow += vec3(0.95, 0.97, 1.0) * fig * smoothstep(0.25, 0.85, hold);
    c += glow * hold * 1.4;
  }
  // Sunrise streak, horizontal, where the sun meets the limb.
  if (uSunPx.z > 0.0) {
    vec2 sq = (frag - uSunPx.xy) / m;
    c += vec3(1.0, 0.75, 0.5) * uSunPx.z * (exp(-abs(sq.y) * 900.0) * exp(-abs(sq.x) * 9.0) * 0.45 + exp(-length(sq) * 30.0) * 0.25);
  }
  if (uWarp.w > 0.001) c = c * (1.0 - 0.85 * uWarp.x) + hyperspace(frag, m);
  // Shooting star: a hairline that brightens toward its head.
  if (uMetI.x > 0.0) {
    vec2 pa = frag - uMet.xy, ba = uMet.zw - uMet.xy;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-3), 0.0, 1.0);
    float d = length(pa - ba * h) / uMetI.y;
    c += vec3(0.85, 0.92, 1.0) * uMetI.x * (h * h * exp(-d * d / 0.55) + 0.6 * exp(-length(frag - uMet.zw) / uMetI.y * 0.9));
  }
  c = aces(c * 1.15);
  float vig = 1.0 - 0.38 * pow(length(uv - 0.5) * 1.35, 2.2);
  c *= vig;
  c = pow(c, vec3(1.0 / 2.2));
  c += (hash12(frag + fract(uTime) * 91.0) - 0.5) * 0.012;
  o = vec4(c * uFade, 1.0);
}`;
