// Living particle matter: a GPGPU particle system. Positions and velocities live in float textures
// and are simulated in fragment shaders (ping-pong render targets via GPUComputationRenderer).
// Motion = incompressible flow noise + spring to a blended target texture + cursor gravity well,
// plus shockwaves and a hover swirl. Rendered as additive soft points.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  HalfFloatType,
  Matrix4,
  NearestFilter,
  Points,
  RGBAFormat,
  ShaderMaterial,
  Vector2,
  Vector4,
  WebGLRenderer,
} from 'three';
import { GPUComputationRenderer } from 'three/examples/jsm/misc/GPUComputationRenderer.js';
import type { Variable } from 'three/examples/jsm/misc/GPUComputationRenderer.js';

const SIM_COMMON = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
`;

// Velocity: springs to the morphing target, flow noise, gravity well, hover swirl, shock front.
const VELOCITY = /* glsl */ `
uniform sampler2D tA;
uniform sampler2D tB;
uniform sampler2D tG;
uniform mat4 uMatA;
uniform mat4 uMatB;
uniform mat4 uMatG;
uniform float uMix;
uniform float uFocus;
uniform float uTime;
uniform float uDt;
uniform float uSpring;
uniform float uDamp;
uniform float uCurl;
uniform float uSnap;
uniform float uShockAmp;
uniform vec2 uSqOff;
uniform float uSqRot;
uniform float uSqScale;
uniform vec4 uWell;
uniform vec4 uShock;
uniform vec4 uHover;
${SIM_COMMON}
// ABC-style flow: each component ignores its own axis, so the field is divergence-free.
vec3 flow(vec3 p, float t) {
  vec3 q = p * 0.06;
  vec3 v = vec3(sin(q.y * 1.3 + t * 0.31) + cos(q.z * 1.7 - t * 0.23),
                sin(q.z * 1.1 + t * 0.27) + cos(q.x * 1.9 + t * 0.19),
                sin(q.x * 1.5 - t * 0.29) + cos(q.y * 1.2 + t * 0.21));
  q *= 3.7;
  v += 0.55 * vec3(sin(q.y + t * 0.5) + cos(q.z * 1.3 - t * 0.3),
                   sin(q.z * 1.2 - t * 0.4) + cos(q.x + t * 0.35),
                   sin(q.x * 0.9 + t * 0.45) + cos(q.y * 1.1 - t * 0.33));
  return v;
}
vec3 place(vec4 s, mat4 m) {
  vec3 p = s.xyz;
  if (abs(s.w - 2.0) < 0.5) {
    float c = cos(uSqRot), n = sin(uSqRot);
    p.xy = mat2(c, n, -n, c) * p.xy * uSqScale + uSqOff;
  }
  return (m * vec4(p, 1.0)).xyz;
}
// Staggered per-particle progress: each particle starts its morph after a random delay.
float stagger(float k, float r) { return smoothstep(0.0, 1.0, clamp(k * 1.7 - r * 0.7, 0.0, 1.0)); }
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec3 pos = texture2D(texturePosition, uv).xyz;
  vec3 vel = texture2D(textureVelocity, uv).xyz;
  float r1 = hash(uv);
  float r2 = hash(uv + 7.31);
  vec4 A = texture2D(tA, uv);
  vec4 B = texture2D(tB, uv);
  vec4 G = texture2D(tG, uv);
  vec3 target = mix(place(A, uMatA), place(B, uMatB), stagger(uMix, r1));
  float f = stagger(uFocus, r2) * step(0.5, G.w);
  target = mix(target, (uMatG * vec4(G.xyz, 1.0)).xyz, f);
  float k = uSpring * (0.6 + 0.8 * r2) * (1.0 + uSnap * 5.0) + f * 9.0;
  vec3 acc = (target - pos) * k;
  acc += flow(pos, uTime) * uCurl * (1.0 - uSnap * 0.9) * (1.0 - f * 0.92);
  vec3 w = uWell.xyz - pos;
  acc += w * uWell.w / (dot(w, w) + 40.0);
  vec3 h = pos - uHover.xyz;
  float hk = uHover.w * exp(-dot(h, h) / 14.0);
  acc += (cross(vec3(0.0, 1.0, 0.0), h) * 4.0 - h * 0.6) * hk;
  vec3 s = pos - uShock.xyz;
  float sd = length(s) + 1e-3;
  float front = exp(-pow((sd - uShock.w) / (3.0 + uShock.w * 0.12), 2.0));
  acc += s / sd * front * uShockAmp * (0.6 + 0.8 * r1);
  vel += acc * uDt;
  vel *= exp(-(uDamp + f * 2.5) * uDt * (1.0 + uSnap * 2.0));
  gl_FragColor = vec4(vel, 1.0);
}`;

const POSITION = /* glsl */ `
uniform float uDt;
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 p = texture2D(texturePosition, uv);
  vec3 v = texture2D(textureVelocity, uv).xyz;
  gl_FragColor = vec4(p.xyz + v * uDt, p.w);
}`;

const RENDER_VS = /* glsl */ `
uniform sampler2D tPos;
uniform sampler2D tVel;
uniform sampler2D tG;
uniform float uScale;
uniform float uSize;
uniform float uPulse;
uniform float uBright;
uniform float uFocus;
uniform float uDim;
uniform vec4 uHover;
attribute vec2 ref;
varying vec3 vColor;
varying float vA;
void main() {
  vec3 p = texture2D(tPos, ref).xyz;
  float sp = length(texture2D(tVel, ref).xyz);
  float r = fract(sin(dot(ref, vec2(12.9898, 78.233))) * 43758.5453);
  float s = smoothstep(0.6, 16.0, sp);
  vec3 col = mix(vec3(0.92, 0.9, 0.86), vec3(0.96, 0.706, 0.0) * 1.25, s);
  if (r > 0.94) col = mix(vec3(0.17, 0.72, 0.82) * 1.3, col, s * 0.5);
  float inGlyph = step(0.5, texture2D(tG, ref).w);
  float dim = 1.0 - uDim * uFocus * (1.0 - inGlyph);
  vec3 hv = p - uHover.xyz;
  float hov = uHover.w * exp(-dot(hv, hv) / 18.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  float px = uSize * (0.55 + 0.9 * r) * (1.0 + uPulse * 0.45 + hov * 0.8) * uScale / max(depth, 0.5);
  // Sub-pixel points flicker: clamp the size and trade the lost area for alpha.
  float cl = max(px, 1.6);
  gl_PointSize = cl;
  float fade = smoothstep(1.5, 10.0, depth) * exp(-pow(depth / 300.0, 2.0));
  vA = fade * dim * uBright * (0.6 + 0.5 * uPulse + hov * 2.0 + s * 0.7 + uFocus * inGlyph * 0.6) * min(1.0, (px * px) / (cl * cl) + 0.35);
  vColor = col;
  gl_Position = projectionMatrix * mv;
}`;

const RENDER_FS = /* glsl */ `
varying vec3 vColor;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 4.5) * (1.0 - d);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * a * vA, 1.0);
}`;

export type ShapeName = 'nebula' | 'emblem' | 'word' | 'const' | 'blank';

export interface Particles {
  points: Points;
  size: number;
  count: number;
  /** 'float' or 'half'. */
  precision: string;
  sim: ShaderMaterial;
  render: ShaderMaterial;
  setTarget(slot: 'A' | 'B' | 'G', data: Float32Array): void;
  /** Hard reset every particle to the given positions (world space). */
  reset(data: Float32Array): void;
  step(dt: number, t: number, matA: Matrix4, matB: Matrix4, matG: Matrix4): void;
}

/** Returns null when float or half-float render targets are unavailable. */
export function createParticles(renderer: WebGLRenderer, size: number): Particles | null {
  const ext = renderer.extensions;
  const full = ext.has('EXT_color_buffer_float');
  const half = full || ext.has('EXT_color_buffer_half_float');
  if (!half || renderer.capabilities.maxVertexTextures === 0) return null;

  const gpu = new GPUComputationRenderer(size, size, renderer);
  if (!full) gpu.setDataType(HalfFloatType);
  const pos0 = gpu.createTexture();
  const vel0 = gpu.createTexture();
  const posVar: Variable = gpu.addVariable('texturePosition', POSITION, pos0);
  const velVar: Variable = gpu.addVariable('textureVelocity', VELOCITY, vel0);
  gpu.setVariableDependencies(posVar, [posVar, velVar]);
  gpu.setVariableDependencies(velVar, [posVar, velVar]);

  const n = size * size;
  const tex = () => {
    const t = new DataTexture(new Float32Array(n * 4), size, size, RGBAFormat, FloatType);
    t.minFilter = t.magFilter = NearestFilter;
    t.needsUpdate = true;
    return t;
  };
  const targets = { A: tex(), B: tex(), G: tex() };
  const vu = velVar.material.uniforms;
  Object.assign(vu, {
    tA: { value: targets.A },
    tB: { value: targets.B },
    tG: { value: targets.G },
    uMatA: { value: new Matrix4() },
    uMatB: { value: new Matrix4() },
    uMatG: { value: new Matrix4() },
    uMix: { value: 0 },
    uFocus: { value: 0 },
    uTime: { value: 0 },
    uDt: { value: 0.016 },
    uSpring: { value: 1 },
    uDamp: { value: 2.6 },
    uCurl: { value: 3 },
    uSnap: { value: 0 },
    uShockAmp: { value: 0 },
    uSqOff: { value: new Vector2() },
    uSqRot: { value: 0 },
    uSqScale: { value: 1 },
    uWell: { value: new Vector4() },
    uShock: { value: new Vector4(0, 0, 0, -100) },
    uHover: { value: new Vector4() },
  });
  posVar.material.uniforms.uDt = vu.uDt;
  const err = gpu.init();
  if (err) {
    console.warn('[lab] GPGPU unavailable:', err);
    return null;
  }

  const ref = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) ref.set([((i % size) + 0.5) / size, (Math.floor(i / size) + 0.5) / size], i * 2);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('ref', new BufferAttribute(ref, 2));
  const render = new ShaderMaterial({
    uniforms: {
      tPos: { value: null },
      tVel: { value: null },
      tG: vu.tG,
      uScale: { value: 1 },
      uSize: { value: 0.22 },
      uPulse: { value: 0 },
      uBright: { value: 1 },
      uFocus: vu.uFocus,
      uDim: { value: 0.75 },
      uHover: vu.uHover,
    },
    vertexShader: RENDER_VS,
    fragmentShader: RENDER_FS,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
  const points = new Points(geo, render);
  points.frustumCulled = false;
  points.renderOrder = 10;

  const api: Particles = {
    points,
    size,
    count: n,
    precision: full ? 'float' : 'half',
    sim: velVar.material,
    render,
    setTarget(slot, data) {
      const t = targets[slot];
      (t.image.data as Float32Array).set(data.subarray(0, n * 4));
      t.needsUpdate = true;
    },
    reset(data) {
      const p = gpu.createTexture();
      (p.image.data as Float32Array).set(data.subarray(0, n * 4));
      const v = gpu.createTexture();
      for (const rt of posVar.renderTargets) gpu.renderTexture(p, rt);
      for (const rt of velVar.renderTargets) gpu.renderTexture(v, rt);
      p.dispose();
      v.dispose();
      api.step(0, 0, new Matrix4(), new Matrix4(), new Matrix4());
    },
    step(dt, t, matA, matB, matG) {
      vu.uDt.value = dt;
      vu.uTime.value = t;
      vu.uMatA.value.copy(matA);
      vu.uMatB.value.copy(matB);
      vu.uMatG.value.copy(matG);
      if (dt > 0) gpu.compute();
      render.uniforms.tPos.value = gpu.getCurrentRenderTarget(posVar).texture;
      render.uniforms.tVel.value = gpu.getCurrentRenderTarget(velVar).texture;
    },
  };
  return api;
}
