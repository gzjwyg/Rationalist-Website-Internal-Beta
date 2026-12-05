// The territory: an endless contour-line terrain drawn entirely in a shader (lines only, no fill).

import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector4 } from 'three';

export const TERRAIN_Y = -26;

const NOISE = /* glsl */ `
vec3 perm(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = perm(perm(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m; m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
float terrain(vec2 p) {
  float h = snoise(p * 0.008) * 14.0;
  h += snoise(p * 0.021 + 7.3) * 5.0;
  h += snoise(p * 0.06 - 3.1) * 1.4;
  return h;
}
`;

const vertexShader = /* glsl */ `
uniform float uTime;
varying float vH;
varying vec2 vXZ;
varying float vDepth;
varying vec2 vW;
${NOISE}
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec2 p = world.xz + vec2(0.0, -uTime * 2.2);
  float h = terrain(p);
  world.y += h;
  vH = h;
  vXZ = p;
  vW = world.xz;
  vec4 mv = viewMatrix * world;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
${NOISE}
uniform vec3 uLine;
uniform vec3 uAccent;
uniform float uTime;
uniform float uFade;
uniform float uPulse;
uniform vec4 uRipple; // world x, z, start time, strength
uniform float uWarp;
varying float vH;
varying vec2 vXZ;
varying float vDepth;
varying vec2 vW;
void main() {
  // Contours every 1.6 units of height, a heavier index line every fifth.
  // Height is re-evaluated per pixel so contours stay smooth however coarse the mesh is.
  float c = terrain(vXZ) / 1.6;
  float minor = 1.0 - smoothstep(0.0, fwidth(c) * 0.9, abs(fract(c + 0.5) - 0.5));
  float c5 = c / 5.0;
  float major = 1.0 - smoothstep(0.0, fwidth(c5) * 1.6, abs(fract(c5 + 0.5) - 0.5));
  // A sparse survey grid: the map's attempt to measure the land.
  vec2 g = vXZ / 24.0;
  vec2 gd = abs(fract(g + 0.5) - 0.5) / fwidth(g);
  float grid = 1.0 - smoothstep(0.0, 1.0, min(gd.x, gd.y));
  // A slow scan band sweeping towards the camera.
  float scan = exp(-pow((fract(vXZ.y / 260.0 + uTime * 0.04) - 0.5) * 26.0, 2.0));
  float fog = exp(-pow(vDepth / 260.0, 2.0));
  float near = smoothstep(4.0, 30.0, vDepth);
  float a = (minor * 0.13 + major * 0.34 + grid * 0.06) * fog * near * uFade;
  vec3 col = mix(uLine, uAccent, scan * major * 0.9);
  a += scan * (minor + major) * 0.3 * fog * uFade;
  // Sound pulse lifts the line glow; a selection sends a ripple ring out from the node's ground point.
  a *= 1.0 + uPulse * 0.6;
  float age = uTime - uRipple.z;
  float ring = exp(-pow((length(vW - uRipple.xy) - age * 46.0) / (2.0 + age * 2.0), 2.0)) * exp(-age * 0.9) * uRipple.w * step(0.0, age);
  col = mix(col, vec3(0.96, 0.706, 0.0), clamp(ring * 1.5, 0.0, 1.0));
  a += ring * (minor * 1.2 + major * 1.6 + 0.05) * fog * uFade;
  // Warp: the contours brighten and shift toward blue as they rush past.
  col = mix(col, vec3(0.32, 0.62, 1.0), uWarp * 0.85);
  a *= 1.0 + uWarp * 1.6;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
}
`;

export function createTerrain(segments: number) {
  const material = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFade: { value: 1 },
      uPulse: { value: 0 },
      uRipple: { value: new Vector4(0, 0, -100, 0) },
      uWarp: { value: 0 },
      uLine: { value: new Color('#d9dccf') },
      uAccent: { value: new Color('#2bb7d0') },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new Mesh(makeGeometry(segments), material);
  mesh.position.y = TERRAIN_Y;
  mesh.frustumCulled = false;
  return {
    mesh,
    material,
    setSegments(n: number) {
      mesh.geometry.dispose();
      mesh.geometry = makeGeometry(n);
    },
  };
}

function makeGeometry(segments: number) {
  const g = new PlaneGeometry(640, 640, segments, segments);
  g.rotateX(-Math.PI / 2);
  return g;
}
