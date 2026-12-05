// GLSL for the pass: card faces in five materials (paper, frosted polymer, brushed aluminium,
// holographic glass, obsidian and gold) with guilloche, emboss, the upgrade dissolve and the
// scan-in; the edge, the backdrop and the particles.

const COMMON = /* glsl */ `
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
// Rough visible-spectrum colour for a wavelength in nm (0 outside 380–720).
vec3 spectral(float l) {
  float t = (l - 380.0) / 340.0;
  if (t < 0.0 || t > 1.0) return vec3(0.0);
  vec3 c = vec3(
    smoothstep(0.45, 0.75, t) + 0.35 * smoothstep(0.12, 0.0, abs(t - 0.06)),
    smoothstep(0.15, 0.45, t) * smoothstep(0.85, 0.55, t),
    smoothstep(0.55, 0.15, t));
  return c * smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.88, t);
}
`;

export const cardVert = /* glsl */ `
uniform vec2 uSize;
varying vec2 vUv;
varying vec3 vObjN;
varying vec3 vPosW;
varying vec3 vNW;
varying vec3 vTW;
varying vec3 vBW;
void main() {
  vUv = position.xy / uSize + 0.5;
  vObjN = normal;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  vNW = normalize(mat3(modelMatrix) * normal);
  vTW = normalize(mat3(modelMatrix) * vec3(normal.z < 0.0 ? -1.0 : 1.0, 0.0, 0.0));
  vBW = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const cardFrag = /* glsl */ `
uniform sampler2D tInkF, tMaskF, tInkB, tMaskB, tInkO, tMaskO;
uniform vec3 uLight;
uniform vec3 uAccent;
uniform float uTime, uIntro, uFoil, uSweep;
// Pass material per level (0 paper, 1 frosted, 2 aluminium, 3 holo, 4 obsidian). During the
// upgrade ceremony uMix runs 0 → 1 and a sweep replaces uMatFrom (old textures) with uMat.
uniform float uMat, uMatFrom, uMix;
uniform vec2 uTexel;
varying vec2 vUv;
varying vec3 vObjN;
varying vec3 vPosW;
varying vec3 vNW;
varying vec3 vTW;
varying vec3 vBW;
${COMMON}

bool gBack, gOld;
vec4 inkAt(vec2 uv) { return gBack ? texture2D(tInkB, uv) : gOld ? texture2D(tInkO, uv) : texture2D(tInkF, uv); }
vec4 maskAt(vec2 uv) { return gBack ? texture2D(tMaskB, uv) : gOld ? texture2D(tMaskO, uv) : texture2D(tMaskF, uv); }

float aaLine(float v, float width) {
  float w = fwidth(v);
  float d = abs(fract(v + 0.5) - 0.5);
  return 1.0 - smoothstep(w * width * 0.5, w * (width * 0.5 + 1.0), d);
}
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

// Shared per-fragment geometry, filled in main().
vec2 uv, q, rq;
float r, guilRing, guilBand, guil, sweepBand, edgeD;

vec3 shade(float m) {
  vec4 ink = inkAt(uv);
  vec4 msk = maskAt(uv);
  // Emboss: height in mask G → normal tilt.
  float hx = maskAt(uv + vec2(uTexel.x, 0.0)).g - maskAt(uv - vec2(uTexel.x, 0.0)).g;
  float hy = maskAt(uv + vec2(0.0, uTexel.y)).g - maskAt(uv - vec2(0.0, uTexel.y)).g;
  vec3 N = normalize(vNW - (vTW * hx + vBW * hy) * 1.3);
  vec3 V = normalize(cameraPosition - vPosW);
  vec3 L = normalize(uLight - vPosW);
  vec3 H = normalize(L + V);
  float NdV = max(dot(N, V), 0.0);
  float NdL = max(dot(N, L), 0.0);
  float NdH = max(dot(N, H), 0.0);
  vec3 col;

  if (m < 0.5) {
    // Recycled paper: pulp mottling, crossed fibres, dark flecks; matte, no specular at all.
    float fib = (vnoise(rot(uv, 0.7) * vec2(900.0, 36.0)) + vnoise(rot(uv, -1.1) * vec2(760.0, 28.0)) + vnoise(rot(uv, 2.3) * vec2(820.0, 44.0))) / 3.0;
    float pulp = vnoise(uv * vec2(50.0, 80.0)) * 0.6 + vnoise(uv * vec2(230.0, 370.0)) * 0.4;
    vec2 cell = floor(uv * vec2(340.0, 544.0));
    float fleck = step(0.993, hash21(cell));
    vec3 paper = vec3(0.86, 0.83, 0.76) * (0.86 + 0.14 * pulp + 0.16 * (fib - 0.5));
    paper = mix(paper, vec3(0.42, 0.39, 0.35) + 0.3 * hash21(cell + 3.0), fleck * 0.75);
    col = mix(paper, vec3(0.28, 0.40, 0.62), guil * 0.2);
    // "Foil" areas become a red rubber-stamp ink that does not take evenly on the fibres.
    float stamp = msk.r * smoothstep(0.3, 0.62, pulp + (fib - 0.5) * 0.6);
    col = mix(col, vec3(0.72, 0.19, 0.15), stamp * 0.85);
    // Printed ink with a little bleed: a soft halo from the blurred coverage, carried by fibres.
    float blur = (inkAt(uv + vec2(uTexel.x, 0.0) * 1.6).a + inkAt(uv - vec2(uTexel.x, 0.0) * 1.6).a
      + inkAt(uv + vec2(0.0, uTexel.y) * 1.6).a + inkAt(uv - vec2(0.0, uTexel.y) * 1.6).a) * 0.25;
    float bleed = clamp(blur * (0.5 + fib), 0.0, 1.0) * 0.4;
    col = mix(col, vec3(0.13, 0.14, 0.19), bleed * (1.0 - ink.a));
    col = mix(col, ink.rgb * 0.9, ink.a * (0.8 + 0.2 * pulp));
    col *= 0.62 + 0.5 * NdL;
  } else if (m < 1.5) {
    // Frosted polymer: milky body, wrapped (scattered) diffuse, broad soft sheen, glowing edges.
    float frost = vnoise(uv * vec2(520.0, 830.0)) * 0.5 + vnoise(uv * vec2(130.0, 208.0)) * 0.5;
    // Light seen through the sheet: dimmer toward the middle, a soft caustic band near the top.
    vec3 body = mix(vec3(0.24, 0.33, 0.42), vec3(0.36, 0.46, 0.56), uv.y) + (frost - 0.5) * 0.06;
    body += vec3(0.12, 0.2, 0.26) * smoothstep(0.45, 0.0, r) * 0.6;
    body *= 0.6 + 0.45 * max((dot(N, L) + 0.6) / 1.6, 0.0);
    body += vec3(0.8, 0.9, 1.0) * pow(NdH, 6.0) * 0.26 * (0.8 + 0.4 * frost);
    body += vec3(0.7, 0.9, 1.0) * pow(1.0 - NdV, 2.0) * 0.16;
    body *= 0.85;
    body += mix(uAccent, vec3(1.0), 0.25) * (exp(-edgeD * 26.0) * 0.8 + exp(-edgeD * 130.0) * 0.6);
    body = mix(body, vec3(0.32, 0.48, 0.6), guil * 0.14);
    // Clear windows where the mask has foil: dark, glossy, lit from inside.
    vec3 clear = vec3(0.04, 0.09, 0.13) + uAccent * (0.15 + 0.3 * NdL) + vec3(1.0) * pow(NdH, 140.0) * 1.4;
    body = mix(body, clear, msk.r * 0.8);
    col = mix(body, ink.rgb, ink.a * 0.92);
  } else if (m < 2.5) {
    // Brushed aluminium: fine lines along x, Kajiya-Kay streak across them, engraved text.
    float brush = vnoise(vec2(uv.x * 5.0, uv.y * 1500.0)) * 0.6 + vnoise(vec2(uv.x * 26.0, uv.y * 3300.0)) * 0.4;
    // Ward lobe: narrow across the grooves (T), long along them (B) → a streak that slides with tilt.
    vec3 T = normalize(vTW + vBW * (brush - 0.5) * 0.08);
    float hT = dot(H, T), hB = dot(H, vBW), hN = max(dot(H, N), 1e-3);
    float streak = exp(-(hT * hT / 0.0016 + hB * hB / 0.25) / (hN * hN)) * (0.5 + 0.9 * brush) * 1.5
      + exp(-(hT * hT / 0.02 + hB * hB / 0.8) / (hN * hN)) * 0.2;
    vec3 metal = vec3(0.5, 0.52, 0.56) * (0.45 + 0.35 * NdL) * (0.88 + 0.26 * brush) + vec3(0.95, 0.97, 1.0) * streak;
    metal = mix(metal, metal * 0.82, guil * 0.5);
    // Engraving: the cut is dark with a bright lip on the edge that faces the light.
    vec2 ig = vec2(inkAt(uv + vec2(uTexel.x, 0.0)).a - inkAt(uv - vec2(uTexel.x, 0.0)).a,
                   inkAt(uv + vec2(0.0, uTexel.y)).a - inkAt(uv - vec2(0.0, uTexel.y)).a);
    vec2 l2 = normalize(vec2(dot(L, vTW), dot(L, vBW)) + 1e-4);
    float lip = dot(ig, l2);
    col = mix(metal, vec3(0.05, 0.055, 0.065) + ink.rgb * 0.4, ink.a * 0.92);
    col += vec3(1.0) * max(-lip, 0.0) * 0.7 - vec3(0.25) * max(lip, 0.0);
    // Foil areas: mirror-polished anodised inlay.
    vec3 inlay = vec3(0.12, 0.2, 0.32) * (0.3 + NdL) + vec3(1.0) * pow(NdH, 180.0) * 2.2 + vec3(0.6, 0.75, 1.0) * streak * 0.8;
    col = mix(col, inlay, msk.r * 0.7);
  } else if (m < 3.5) {
    // Holographic glass: thin-film interference plus a diffraction grating under clear glass.
    vec3 base = mix(vec3(0.012, 0.018, 0.035), vec3(0.03, 0.055, 0.1), uv.y);
    base += uAccent * 0.05 * smoothstep(0.5, 0.0, r);
    base *= 0.7 + 0.5 * NdL;
    float thick = 320.0 + 260.0 * vnoise(uv * 3.0 + 0.7) + 120.0 * guil;
    float sinT = sqrt(1.0 - NdV * NdV) / 1.45;
    float cosT = sqrt(1.0 - sinT * sinT);
    vec3 film = 0.5 + 0.5 * cos(6.2831853 * 2.0 * 1.45 * thick * cosT / vec3(650.0, 532.0, 450.0));
    film = mix(vec3(dot(film, vec3(0.333))), film, 1.6);
    vec2 gd = normalize(rq + 1e-4);
    vec3 G = normalize(vTW * gd.x + vBW * gd.y);
    float s = abs(dot(V, G) + dot(L, G));
    float d = 1450.0;
    vec3 grat = spectral(d * s) + 0.6 * spectral(d * s / 2.0) + 0.35 * spectral(d * s / 3.0);
    float sparkle = step(0.985, hash21(floor(uv * vec2(260.0, 416.0)))) * pow(NdH, 20.0) * 2.0;
    vec3 foil = clamp(mix(film, grat * 1.6, 0.5), 0.0, 2.0);
    foil = max(mix(vec3(dot(foil, vec3(0.3, 0.5, 0.2))), foil, 1.7), 0.0);
    float foilLight = 0.16 + 1.1 * pow(NdH, 14.0) + 0.6 * sweepBand;
    float foilMask = clamp(msk.r + (gBack ? 0.03 : 0.06) + guil * (gBack ? 0.14 : 0.32), 0.0, 1.0) * uFoil;
    col = base + foil * foilMask * foilLight + vec3(sparkle) * (msk.r + guil * 0.4);
    col += guil * 0.05 * (0.5 + NdL);
    vec3 inkCol = ink.rgb * (0.85 + 0.35 * NdL);
    inkCol = mix(inkCol, foil * 1.3 + 0.35, msk.r * 0.75);
    col = mix(col, inkCol, ink.a);
    col += vec3(0.9, 0.95, 1.0) * (pow(NdH, 220.0) * 0.6 + sweepBand * 0.06);
    col += uAccent * pow(1.0 - NdV, 3.0) * 0.35;
  } else {
    // Obsidian and gold: deep glassy black with flow banding and a studio reflection; gold
    // guilloche, emblem and lettering with a metallic response; a faint emissive rim.
    vec3 R = reflect(-V, N);
    float flow = vnoise(vec2(q.x * 3.0 + q.y * 7.0, q.y * 26.0) + vnoise(q * 5.0) * 2.5);
    vec3 obs = vec3(0.010, 0.009, 0.014) + vec3(0.035, 0.022, 0.05) * flow * flow;
    float box = smoothstep(0.985, 0.995, dot(R, normalize(vec3(-0.35, 0.45, 0.82))));
    float fres = 0.04 + 0.96 * pow(1.0 - NdV, 5.0);
    obs += vec3(0.75, 0.8, 0.9) * (box * 0.5 + smoothstep(0.2, 1.0, R.y) * fres * 0.5);
    // A close light makes H vary slowly over the card, so sharp highlights are measured on R·L.
    float rl = max(dot(R, L), 0.0);
    float glint = smoothstep(0.99955, 0.99992, rl) + smoothstep(0.996, 0.9995, rl) * 0.15;
    obs += vec3(1.0) * (glint * 2.5 + pow(rl, 300.0) * 0.18);
    vec3 gold = vec3(1.0, 0.72, 0.30);
    vec3 goldLit = gold * (0.16 + 0.6 * NdL) + gold * pow(rl, 40.0) * 1.4 + vec3(1.0, 0.9, 0.7) * glint * 2.0 + gold * sweepBand * 0.45;
    float gm = clamp(msk.r + guilRing * 0.75 + guilBand * 0.12, 0.0, 1.0);
    col = mix(obs, goldLit, gm);
    col = mix(col, ink.rgb * (0.35 + 0.6 * NdL) + gold * (pow(rl, 40.0) * 1.2 + sweepBand * 0.3), ink.a);
    col += vec3(1.0, 0.55, 0.18) * exp(-edgeD * 70.0) * (0.35 + 0.1 * sin(uTime * 1.4));
  }
  return col;
}

void main() {
  gBack = vObjN.z < 0.0;
  gOld = false;
  uv = gBack ? vec2(1.0 - vUv.x, vUv.y) : vUv;

  // Scan-in: the face appears from the top edge down, behind a bright scan line.
  float scanY = 1.0 - uv.y;
  float front = uIntro * 1.25 - 0.1;
  if (scanY > front) {
    float lines = aaLine(uv.y * 90.0, 0.4) * 0.5 + aaLine(uv.x * 5.0, 0.6) * 0.25;
    float frame = 1.0 - smoothstep(0.0, 0.012, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y) * 1.6));
    float a0 = max(lines, frame) * smoothstep(0.0, 0.2, uIntro) * (0.75 + 0.25 * sin(uTime * 40.0 + uv.y * 30.0));
    if (a0 < 0.06) discard;
    gl_FragColor = vec4(uAccent * a0 * 0.6, 1.0);
    return;
  }
  float edge = exp(-abs(scanY - front) * 90.0) * (1.0 - smoothstep(0.85, 1.0, uIntro));

  // Card-space coordinates, aspect-correct (width 5, height 8 → units of card height).
  q = (uv - 0.5) * vec2(0.625, 1.0);
  rq = q - vec2(0.0, 0.125);
  r = length(rq);
  float a = atan(rq.y, rq.x);
  vec2 e2 = min(uv, 1.0 - uv) * vec2(0.625, 1.0);
  edgeD = min(e2.x, e2.y);

  // Procedural guilloche: two counter-rotating rosettes plus wave bands.
  float g1 = aaLine(r * 40.0 + 0.32 * sin(a * 18.0 + r * 30.0), 0.6);
  float g2 = aaLine(r * 40.0 + 0.32 * sin(-a * 18.0 + r * 30.0 + 1.7), 0.6);
  float g3 = aaLine((q.y + 0.012 * sin(q.x * 70.0 + q.y * 9.0)) * 120.0, 0.5) * 0.5;
  float ring = gBack ? 0.0 : smoothstep(0.4, 0.26, r) * smoothstep(0.08, 0.14, r);
  guilRing = max(g1, g2) * ring;
  guilBand = g3 * (1.0 - ring);
  guil = max(guilRing, guilBand * 0.6);

  float sw = (uv.x * 0.55 + uv.y * 0.85 - uSweep) * 5.5;
  sweepBand = exp(-sw * sw);

  vec3 col = shade(uMat);
  if (uMix < 1.0 && !gBack) {
    // Upgrade: a ragged front sweeps from the top-left corner; behind it the old material remains.
    float n = vnoise(uv * vec2(7.0, 11.0)) * 0.16 + vnoise(uv * vec2(40.0, 64.0)) * 0.05;
    float s = (1.0 - uv.y) * 0.75 + uv.x * 0.3 + n;
    float k = s - (uMix * 1.5 - 0.2);
    if (k > 0.0) {
      gOld = true;
      col = shade(uMatFrom);
    }
    col += uAccent * exp(-abs(k) * 45.0) * 2.2 + vec3(1.0) * exp(-abs(k) * 220.0) * 2.5;
    col += uAccent * step(0.0, -k) * step(0.97, hash21(floor(uv * vec2(120.0, 192.0)) + floor(uTime * 12.0))) * exp(k * 12.0);
  }

  // Intro scan line and scan texture.
  col += uAccent * edge * 2.5;
  col *= 1.0 - (1.0 - uIntro) * 0.4 * (0.5 + 0.5 * sin(uv.y * 900.0));

  col = col / (1.0 + col * 0.25);
  gl_FragColor = vec4(col, 1.0);
}
`;

export const edgeVert = /* glsl */ `
varying vec3 vNW;
varying vec3 vPosW;
varying float vY;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  vNW = normalize(mat3(modelMatrix) * normal);
  vY = position.y;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const edgeFrag = /* glsl */ `
uniform vec3 uLight;
uniform vec3 uAccent;
uniform float uIntro, uMat, uMatFrom, uMix;
varying vec3 vNW;
varying vec3 vPosW;
varying float vY;
void main() {
  if ((2.0 - vY) / 4.0 > uIntro * 1.25 - 0.1) discard;
  vec3 N = normalize(vNW);
  vec3 V = normalize(cameraPosition - vPosW);
  vec3 L = normalize(uLight - vPosW);
  float NdH = max(dot(N, normalize(L + V)), 0.0);
  float NdL = max(dot(N, L), 0.0);
  float ndv = max(dot(N, V), 0.0);
  float m = uMix < 0.5 ? uMatFrom : uMat;
  vec3 col;
  if (m < 0.5) col = vec3(0.72, 0.69, 0.62) * (0.45 + 0.5 * NdL);
  else if (m < 1.5) col = vec3(0.55, 0.65, 0.75) * 0.6 + mix(uAccent, vec3(1.0), 0.4) * 0.55 + vec3(1.0) * pow(NdH, 8.0) * 0.3;
  else if (m < 2.5) col = vec3(0.55, 0.57, 0.6) * (0.35 + 0.6 * NdL) + vec3(1.0) * pow(NdH, 50.0) * 1.3;
  else if (m < 3.5) {
    vec3 film = 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.33, 0.67) + ndv * 1.3 + vY * 0.15));
    col = vec3(0.08, 0.1, 0.14) + film * 0.35 * (0.3 + NdH) + vec3(1.0) * pow(NdH, 40.0);
  } else col = vec3(1.0, 0.72, 0.3) * (0.22 + 0.6 * NdL) + vec3(1.0, 0.9, 0.7) * pow(NdH, 50.0) * 1.6 + vec3(1.0, 0.55, 0.18) * 0.2;
  col += uAccent * pow(1.0 - ndv, 2.0) * 0.3;
  gl_FragColor = vec4(col, 1.0);
}
`;

export const bgVert = /* glsl */ `
varying vec2 vP;
void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.9999, 1.0); }
`;

export const bgFrag = /* glsl */ `
uniform vec2 uRes;
uniform vec2 uLightS;
uniform vec3 uAccent;
uniform float uTime, uIntro;
varying vec2 vP;
${COMMON}
void main() {
  vec2 p = vP * vec2(uRes.x / uRes.y, 1.0);
  float r = length(p - vec2(0.0, 0.05));
  vec3 col = vec3(0.008, 0.011, 0.02);
  col += uAccent * 0.16 * exp(-r * r * 2.6) * (0.6 + 0.4 * uIntro);
  col += vec3(0.25, 0.35, 0.6) * 0.05 * exp(-length(p - uLightS * vec2(uRes.x / uRes.y, 1.0)) * 2.0);
  // Perspective floor grid under the card.
  if (p.y < -0.42) {
    float z = 0.35 / (-p.y - 0.3);
    vec2 g = vec2(p.x * z * 3.0, z * 2.0 - uTime * 0.15);
    vec2 w = fwidth(g);
    vec2 l = smoothstep(w * 1.5, vec2(0.0), abs(fract(g + 0.5) - 0.5));
    float fade = smoothstep(-0.42, -0.6, p.y) * exp(-abs(p.x) * 0.9);
    col += uAccent * max(l.x, l.y) * 0.12 * fade;
    col += uAccent * 0.08 * exp(-(p.y + 0.5) * (p.y + 0.5) * 64.0) * exp(-p.x * p.x * 6.0); // card glow on floor
  }
  // Faint stars.
  vec2 sp = floor(gl_FragCoord.xy / 3.0);
  float st = step(0.997, hash21(sp)) * (0.5 + 0.5 * sin(uTime * 2.0 + hash21(sp + 7.0) * 30.0));
  col += vec3(st) * 0.5;
  col += (hash21(gl_FragCoord.xy + fract(uTime)) - 0.5) * 0.012; // dither
  col *= 1.0 - 0.55 * smoothstep(0.6, 1.5, length(vP));
  gl_FragColor = vec4(col, 1.0);
}
`;

export const ptsVert = /* glsl */ `
attribute vec3 aStart;
attribute float aSeed;
uniform float uIntro, uTime, uPx, uDust;
varying float vA;
void main() {
  vec3 p;
  if (uDust > 0.5) {
    p = aStart + vec3(sin(uTime * 0.2 + aSeed * 40.0) * 0.3, mod(uTime * 0.08 + aSeed * 9.0, 9.0) - 4.5 - aStart.y, 0.0);
    p.y += aStart.y;
    vA = 0.35 * smoothstep(4.5, 3.0, abs(p.y)) * (0.4 + 0.6 * sin(uTime + aSeed * 50.0) * sin(uTime + aSeed * 50.0));
  } else {
    float t = clamp(uIntro * 1.6 - aSeed * 0.6, 0.0, 1.0);
    float e = 1.0 - pow(1.0 - t, 3.0);
    p = mix(aStart, position, e);
    vA = smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.75, 1.0, t)) * 1.4;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uPx * (uDust > 0.5 ? 1.6 : 4.0) / -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const ptsFrag = /* glsl */ `
uniform vec3 uAccent;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d) * vA;
  gl_FragColor = vec4((uAccent * 0.8 + 0.4) * a, a);
}
`;
