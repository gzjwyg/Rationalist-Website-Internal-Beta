// The 3D reasoning core: attractor filaments in a glass sphere, orbital rings, the evidence field
// with its spoiler shell and retrieval beam, token sparks and citation satellites.
// Filament motion runs entirely in the vertex shader (a precomputed attractor trajectory in a float
// texture, sampled at a moving window per filament), so the CPU only updates a few uniforms.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  FloatType,
  Group,
  LineLoop,
  LineSegments,
  Mesh,
  NearestFilter,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  RGBAFormat,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Tier } from '../types.ts';
import type { CoreData, CoreView, Mode, SatSpec, ScopeKey } from './types.ts';
import { GLASS_R, ORBIT_R, RINGS, attractor, layoutField, rng, shellRadius } from './field.ts';
import { coreAnchor } from './layout.ts';

export interface CoreOptions {
  host: HTMLElement;
  labels: HTMLElement;
  data: CoreData;
  tier: Tier;
  onSatellite(n: number, el: HTMLElement, hover: boolean): void;
  onLock(n: number, ok: boolean): void;
}

export type Core3D = CoreView & { setTier(t: Tier): void; drawCalls(): number; canvas: HTMLCanvasElement };

const TW = 512, TH = 256, TN = TW * TH;
const TIER_CFG: Record<Tier, { dpr: number; filaments: number; antialias: boolean }> = {
  medium: { dpr: 1.5, filaments: 1600, antialias: true },
  low: { dpr: 1, filaments: 800, antialias: false },
};
const MAX_SEG = 26;
/** The retrieval sweep turns in a plane tilted toward the camera, so it reads as a disc. */
const SWEEP_TILT = 0.5;
const SWEEP_GLSL = /* glsl */ `
vec3 sweepLocal(vec3 p) {
  float c = ${Math.cos(SWEEP_TILT).toFixed(5)}, s = ${Math.sin(SWEEP_TILT).toFixed(5)};
  return vec3(p.x, p.y * c + p.z * s, -p.y * s + p.z * c);
}`;

interface ModeTarget {
  speed: number;
  fold: number;
  spin: number;
  beam: number;
  gain: number;
  stride: number;
  heart: number;
  tint: number; // 0 cyan, 1 amber, 2 red
}
const MODES: Record<Mode, ModeTarget> = {
  idle: { speed: 26, fold: 0, spin: 0.06, beam: 0, gain: 1, stride: 2.4, heart: 1, tint: 0 },
  listening: { speed: 34, fold: 0, spin: 0.12, beam: 0, gain: 1.1, stride: 2.4, heart: 1.15, tint: 0 },
  thinking: { speed: 150, fold: 1, spin: 1.3, beam: 1, gain: 1.1, stride: 4.2, heart: 1.25, tint: 0 },
  answering: { speed: 60, fold: 0.35, spin: 0.45, beam: 0, gain: 1.2, stride: 3, heart: 1.3, tint: 0 },
  answered: { speed: 24, fold: 0, spin: 0.08, beam: 0, gain: 1, stride: 2.4, heart: 1, tint: 0 },
  insufficient: { speed: 12, fold: 0.15, spin: 0.04, beam: 0, gain: 0.85, stride: 2.2, heart: 0.8, tint: 1 },
  refused: { speed: 12, fold: 0.15, spin: 0.04, beam: 0, gain: 0.85, stride: 2.2, heart: 0.8, tint: 1 },
  error: { speed: 5, fold: 0, spin: 0.01, beam: 0, gain: 0.32, stride: 2, heart: 0.3, tint: 2 },
};
// Inner and outer filament colours per tint.
const TINTS = [
  [new Color(0.78, 0.95, 1.0), new Color(0.32, 0.42, 1.0)],
  [new Color(1.0, 0.82, 0.45), new Color(0.85, 0.42, 0.12)],
  [new Color(1.0, 0.45, 0.4), new Color(0.45, 0.12, 0.2)],
];

// ---- shaders ------------------------------------------------------------------------------
const FIL_COMMON = /* glsl */ `
uniform sampler2D uTraj;
uniform float uHead, uStride, uTime, uFold, uLean, uPulse, uPulseR, uBreath;
uniform vec3 uLeanDir;
attribute vec3 aInfo;
varying float vA;
varying float vR;
vec3 trajAt(float idx) {
  idx = mod(idx, ${TN}.0);
  float i0 = floor(idx);
  float i1 = mod(i0 + 1.0, ${TN}.0);
  vec3 a = texelFetch(uTraj, ivec2(int(mod(i0, ${TW}.0)), int(i0 / ${TW}.0)), 0).xyz;
  vec3 b = texelFetch(uTraj, ivec2(int(mod(i1, ${TW}.0)), int(i1 / ${TW}.0)), 0).xyz;
  return mix(a, b, idx - i0);
}
vec3 filament(float j) {
  float head = aInfo.x * ${TN}.0 + uHead * (0.75 + 0.5 * aInfo.z);
  vec3 p = trajAt(head - (1.0 - j) * uStride * ${MAX_SEG}.0);
  p += 0.07 * vec3(sin(p.y * 2.7 + uTime * 0.31), sin(p.z * 2.3 + uTime * 0.23), sin(p.x * 2.9 + uTime * 0.27));
  float r = length(p);
  float tw = uFold * (1.5 - r) * 1.8;
  float cs = cos(tw), sn = sin(tw);
  p.xz = mat2(cs, -sn, sn, cs) * p.xz;
  p *= mix(1.0, 0.5 + 0.38 * r, uFold);
  p *= 1.0 + uBreath;
  float w = exp(-pow((r - uPulseR) * 5.0, 2.0)) * uPulse;
  p *= 1.0 + 0.13 * w;
  float facing = 0.5 + 0.5 * dot(p / max(r, 1e-3), uLeanDir);
  p += uLeanDir * uLean * 0.38 * facing * facing;
  vA = (0.5 + 0.5 * fract(aInfo.z * 7.31)) * (1.0 + 1.8 * w);
  vR = r;
  return p;
}`;

const FIL_FRAG = /* glsl */ `
uniform vec3 uColA, uColB;
uniform float uGain;
varying float vA;
varying float vR;
void main() {
  vec3 c = mix(uColA, uColB, smoothstep(0.15, 1.15, vR));
  gl_FragColor = vec4(c, vA * uGain);
}`;

const SPRITE_FRAG = /* glsl */ `
varying vec3 vCol;
varying float vB;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  float a = smoothstep(1.0, 0.0, r);
  a = a * a * 0.7 + smoothstep(0.4, 0.0, r) * 1.2;
  gl_FragColor = vec4(vCol, a * vB);
}`;

function additive(o: ConstructorParameters<typeof ShaderMaterial>[0]) {
  return new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, ...o });
}

export async function createCore(o: CoreOptions): Promise<Core3D> {
  let cfg = TIER_CFG[o.tier];
  const renderer = new WebGLRenderer({ antialias: cfg.antialias, powerPreference: 'high-performance' });
  renderer.setClearColor(0x03050a, 1);
  renderer.info.autoReset = false;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.dpr));
  const canvas = renderer.domElement;
  canvas.className = 'cr-canvas';
  o.host.prepend(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(36, 1, 0.1, 100);
  const camBase = new Vector3(0, 1.1, 13.5);
  let time = 0;
  const px = () => renderer.getPixelRatio();

  // ---- background: soft radial depth, faint range circles -------------------------------
  const bgGeo = new BufferGeometry();
  bgGeo.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const bgMat = new ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: { uCenter: { value: [0.5, 0.5] }, uAspect: { value: 1 }, uTint: { value: new Color(0.05, 0.12, 0.2) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = position.xy*0.5+0.5; gl_Position = vec4(position.xy, 0.999, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uCenter; uniform float uAspect; uniform vec3 uTint; varying vec2 vUv;
      void main() {
        vec2 d = vUv - uCenter; d.x *= uAspect;
        float r = length(d);
        vec3 c = vec3(0.012, 0.018, 0.03) + uTint * exp(-r * r * 7.0) * 0.4;
        float rings = smoothstep(0.004, 0.0, abs(fract(r * 9.0) - 0.5) - 0.497) * 0.018 * smoothstep(0.9, 0.2, r);
        c += vec3(0.4, 0.6, 0.8) * rings;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const bg = new Mesh(bgGeo, bgMat);
  bg.frustumCulled = false;
  bg.renderOrder = -10;
  scene.add(bg);

  // ---- filaments ---------------------------------------------------------------------------
  const traj = attractor(TN);
  const texData = new Float32Array(TN * 4);
  for (let i = 0; i < TN; i++) texData.set([traj[i * 3], traj[i * 3 + 1], traj[i * 3 + 2], 1], i * 4);
  const trajTex = new DataTexture(texData, TW, TH, RGBAFormat, FloatType);
  trajTex.minFilter = trajTex.magFilter = NearestFilter;
  trajTex.needsUpdate = true;

  const MAXF = TIER_CFG.medium.filaments;
  const r1 = rng(7);
  const fInfo = Array.from({ length: MAXF }, () => [r1(), r1()]);
  const segInfo = new Float32Array(MAXF * MAX_SEG * 2 * 3);
  let k = 0;
  for (let f = 0; f < MAXF; f++)
    for (let j = 0; j < MAX_SEG; j++)
      for (const jj of [j, j + 1]) {
        segInfo.set([fInfo[f][0], jj / MAX_SEG, fInfo[f][1]], k);
        k += 3;
      }
  const filGeo = new BufferGeometry();
  filGeo.setAttribute('aInfo', new BufferAttribute(segInfo, 3));
  filGeo.setAttribute('position', new BufferAttribute(new Float32Array(MAXF * MAX_SEG * 2 * 3), 3));
  const filU = {
    uTraj: { value: trajTex },
    uHead: { value: 0 },
    uStride: { value: 2.4 },
    uTime: { value: 0 },
    uFold: { value: 0 },
    uLean: { value: 0 },
    uPulse: { value: 0 },
    uPulseR: { value: 0 },
    uBreath: { value: 0 },
    uLeanDir: { value: new Vector3(0, -0.75, 0.66).normalize() },
    uColA: { value: TINTS[0][0].clone() },
    uColB: { value: TINTS[0][1].clone() },
    uGain: { value: 1 },
    uPx: { value: 1 },
  };
  const filMat = additive({
    uniforms: filU,
    vertexShader: /* glsl */ `${FIL_COMMON}
      void main() {
        vec3 p = filament(aInfo.y);
        vA *= pow(aInfo.y, 1.5) * 0.55;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: FIL_FRAG,
  });
  const filaments = new LineSegments(filGeo, filMat);
  filaments.frustumCulled = false;
  scene.add(filaments);

  const headInfo = new Float32Array(MAXF * 3);
  for (let f = 0; f < MAXF; f++) headInfo.set([fInfo[f][0], 1, fInfo[f][1]], f * 3);
  const headGeo = new BufferGeometry();
  headGeo.setAttribute('aInfo', new BufferAttribute(headInfo, 3));
  headGeo.setAttribute('position', new BufferAttribute(new Float32Array(MAXF * 3), 3));
  const headMat = additive({
    uniforms: filU,
    vertexShader: /* glsl */ `${FIL_COMMON}
      uniform float uPx;
      void main() {
        vec3 p = filament(1.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (1.6 + 2.2 * vA) * uPx * (13.0 / -mv.z);
        vA *= 0.75;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColA, uColB; uniform float uGain; varying float vA; varying float vR;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        vec3 c = mix(vec3(1.0), mix(uColA, uColB, smoothstep(0.2, 1.2, vR)), 0.5);
        gl_FragColor = vec4(c, smoothstep(1.0, 0.0, d) * vA * uGain);
      }`,
  });
  const heads = new Points(headGeo, headMat);
  heads.frustumCulled = false;
  scene.add(heads);

  // ---- heart glow (camera-facing quad) ----------------------------------------------------
  const heartU = { uSize: { value: 2.2 }, uColor: { value: new Color(0.6, 0.85, 1.0) }, uI: { value: 1 } };
  const heart = new Mesh(
    new PlaneGeometry(2, 2),
    additive({
      uniforms: heartU,
      vertexShader: `uniform float uSize; varying vec2 vP;
        void main(){ vP = position.xy; vec4 mv = modelViewMatrix*vec4(0.0,0.0,0.0,1.0); mv.xy += position.xy*uSize; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uI; varying vec2 vP;
        void main(){ float r = length(vP); float a = exp(-r*r*14.0)*0.85 + exp(-r*r*3.5)*0.07; a *= smoothstep(1.0, 0.7, r);
          gl_FragColor = vec4(mix(uColor, vec3(1.0), exp(-r*r*40.0)), a*uI); }`,
    }),
  );
  heart.frustumCulled = false;
  scene.add(heart);

  // ---- glass sphere -------------------------------------------------------------------------
  const fresnelVS = /* glsl */ `
    varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() {
      vP = position;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`;
  const glassU = { uI: { value: 1 }, uColor: { value: new Color(0.55, 0.8, 1.0) }, uTime: { value: 0 } };
  const glass = new Mesh(
    new SphereGeometry(GLASS_R, 72, 48),
    additive({
      side: DoubleSide,
      uniforms: glassU,
      vertexShader: fresnelVS,
      fragmentShader: /* glsl */ `
        uniform float uI; uniform vec3 uColor; uniform float uTime;
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(f, 3.0);
          float lat = asin(clamp(vP.y / ${GLASS_R}, -1.0, 1.0));
          float lines = smoothstep(0.03, 0.0, abs(fract(lat * 5.73 + 0.5) - 0.5)) * 0.5;
          float scan = smoothstep(0.08, 0.0, abs(fract(vP.y * 0.25 - uTime * 0.06) - 0.5) - 0.42);
          float a = pow(f, 4.0) * 0.5 + lines * pow(f, 1.4) * 0.06 + scan * 0.02;
          gl_FragColor = vec4(uColor, a * uI);
        }`,
    }),
  );
  scene.add(glass);

  // ---- orbital rings --------------------------------------------------------------------------
  const ringU = { uI: { value: 1 }, uColor: { value: new Color(0.6, 0.85, 1.0) } };
  const ringMat = additive({
    uniforms: ringU,
    vertexShader: `attribute float aAng; varying float vAng; void main(){ vAng = aAng; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uI; uniform vec3 uColor; varying float vAng;
      void main() {
        float t = vAng / 6.2831853;
        float arc = smoothstep(0.0, 0.02, t) * smoothstep(0.24, 0.12, t);
        float ticks = step(0.8, fract(t * 96.0)) * 0.5;
        float a = 0.16 + ticks * 0.25 + arc * 0.75;
        gl_FragColor = vec4(uColor, a * uI);
      }`,
  });
  const rings = RINGS.map((r, i) => {
    const n = 360;
    const pos = new Float32Array(n * 3);
    const ang = new Float32Array(n);
    for (let s = 0; s < n; s++) {
      const a = (s / n) * Math.PI * 2;
      pos.set([Math.cos(a) * r, 0, Math.sin(a) * r], s * 3);
      ang[s] = a;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aAng', new BufferAttribute(ang, 1));
    const line = new LineLoop(g, ringMat);
    const holder = new Group();
    holder.rotation.set([0.32, -0.5, 1.15][i], [0, 0.8, -0.6][i], [0.12, 0.3, -0.25][i]);
    holder.add(line);
    scene.add(holder);
    return { line, dir: i % 2 ? -1 : 1 };
  });

  // ---- evidence field -------------------------------------------------------------------------
  const fieldPos = layoutField(o.data);
  const N = o.data.items.length;
  const kinds = new Float32Array(N);
  const radii = new Float32Array(N);
  const seeds = new Float32Array(N);
  const hidden = new Float32Array(N);
  const r2 = rng(99);
  o.data.items.forEach((it, i) => {
    kinds[i] = it.k === 'hpmor' ? 0 : it.k === 'term' ? 2 : 1;
    radii[i] = Math.hypot(fieldPos[i * 3], fieldPos[i * 3 + 1], fieldPos[i * 3 + 2]);
    seeds[i] = r2();
  });
  const fieldGeo = new BufferGeometry();
  fieldGeo.setAttribute('position', new BufferAttribute(fieldPos, 3));
  fieldGeo.setAttribute('aKind', new BufferAttribute(kinds, 1));
  fieldGeo.setAttribute('aR', new BufferAttribute(radii, 1));
  fieldGeo.setAttribute('aSeed', new BufferAttribute(seeds, 1));
  const hideAttr = new BufferAttribute(hidden, 1);
  fieldGeo.setAttribute('aHide', hideAttr);
  const fieldU = {
    uShell: { value: shellRadius(8, o.data.chapters) },
    uScopeH: { value: 1 },
    uScopeL: { value: 1 },
    uBeam: { value: 0 },
    uBeamOn: { value: 0 },
    uTime: { value: 0 },
    uPx: { value: 1 },
    uFlash: { value: 0 },
    uDim: { value: 1 },
  };
  const field = new Points(
    fieldGeo,
    additive({
      uniforms: fieldU,
      vertexShader: /* glsl */ `
        ${SWEEP_GLSL}
        uniform float uShell, uScopeH, uScopeL, uBeam, uBeamOn, uTime, uPx, uFlash, uDim;
        attribute float aKind, aR, aSeed, aHide;
        varying vec3 vCol; varying float vB;
        void main() {
          bool hp = aKind < 0.5;
          float inside = hp ? step(aR, uShell) : 1.0;
          float act = hp ? uScopeH : uScopeL;
          float base = hp ? 0.9 : (aKind < 1.5 ? 1.3 : 0.55);
          vec3 lp = sweepLocal(position);
          float ang = atan(lp.z, lp.x);
          float behind = mod(uBeam - ang, 6.2831853);
          float beam = exp(-behind * 6.0) * uBeamOn * mix(0.25, 1.0, inside);
          float tw = 0.7 + 0.3 * sin(uTime * 1.3 + aSeed * 40.0);
          vB = (base * tw * mix(0.32, 1.0, inside) + beam * 1.4) * mix(0.18, 1.0, act) * uDim * (1.0 - aHide);
          vec3 cIn = hp ? vec3(0.62, 0.78, 1.0) : (aKind < 1.5 ? vec3(1.0, 0.9, 0.72) : vec3(0.4, 0.78, 0.9));
          vec3 cOut = vec3(0.62, 0.42, 0.55);
          vCol = mix(cOut, cIn, inside) + vec3(1.0, 0.6, 0.3) * uFlash * (1.0 - inside) * (hp ? 1.0 : 0.0);
          vB += uFlash * (1.0 - inside) * (hp ? 0.9 : 0.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float size = hp ? 5.0 : (aKind < 1.5 ? 8.5 : 3.6);
          gl_PointSize = size * (1.0 + beam * 1.5) * uPx * (13.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: SPRITE_FRAG,
    }),
  );
  field.frustumCulled = false;
  scene.add(field);

  // ---- retrieval beam: a radar sweep across the field's equator --------------------------
  const beamU = { uOn: { value: 0 }, uBeam: { value: 0 } };
  const sweepGeo = new RingGeometry(1.7, 6.6, 160, 1);
  sweepGeo.rotateX(-Math.PI / 2);
  sweepGeo.rotateX(SWEEP_TILT);
  const blade = new Mesh(
    sweepGeo,
    additive({
      side: DoubleSide,
      uniforms: beamU,
      vertexShader: `${SWEEP_GLSL} varying vec3 vP; void main(){ vP = sweepLocal(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform float uOn, uBeam; varying vec3 vP;
        void main(){
          float ang = atan(vP.z, vP.x);
          float behind = mod(uBeam - ang, 6.2831853);
          float r = length(vP.xz);
          float fade = smoothstep(1.7, 2.3, r) * smoothstep(6.6, 4.5, r);
          float a = exp(-behind * 2.4) * 0.12 + smoothstep(0.03, 0.0, behind) * 0.22;
          a += smoothstep(0.02, 0.0, abs(fract(r * 1.6) - 0.5) - 0.48) * exp(-behind * 1.2) * 0.12;
          gl_FragColor = vec4(0.55, 0.85, 1.0, a * fade * uOn); }`,
    }),
  );
  scene.add(blade);

  // ---- spoiler shell ------------------------------------------------------------------------
  const shellU = { uI: { value: 1 }, uFlash: { value: 0 }, uTime: { value: 0 } };
  const shell = new Mesh(
    new SphereGeometry(1, 72, 48),
    additive({
      side: DoubleSide,
      uniforms: shellU,
      vertexShader: fresnelVS,
      fragmentShader: /* glsl */ `
        uniform float uI, uFlash, uTime; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float lon = atan(vP.z, vP.x) * 9.549;
          float lat = asin(clamp(vP.y, -1.0, 1.0)) * 9.549;
          float g = max(smoothstep(0.06, 0.0, abs(fract(lon) - 0.5) - 0.44), smoothstep(0.06, 0.0, abs(fract(lat) - 0.5) - 0.44));
          float a = pow(f, 5.0) * 0.16 + g * pow(f, 2.0) * 0.035;
          a *= 1.0 + uFlash * 4.0;
          vec3 c = mix(vec3(0.78, 0.6, 1.0), vec3(1.0, 0.7, 0.35), uFlash);
          gl_FragColor = vec4(c, a * uI);
        }`,
    }),
  );
  scene.add(shell);

  // ---- sparks: one per streamed token, core → answer panel --------------------------------
  const SPARKS = 160;
  const sStart = new Float32Array(SPARKS).fill(-99);
  const sDir = new Float32Array(SPARKS * 3);
  const sTarget = new Float32Array(SPARKS * 3);
  const r3 = rng(5);
  for (let i = 0; i < SPARKS; i++) {
    const v = new Vector3(r3() - 0.5, r3() - 0.5, r3() - 0.5).normalize();
    sDir.set([v.x, v.y, v.z], i * 3);
  }
  const sparkGeo = new BufferGeometry();
  sparkGeo.setAttribute('position', new BufferAttribute(new Float32Array(SPARKS * 3), 3));
  const startAttr = new BufferAttribute(sStart, 1);
  const targetAttr = new BufferAttribute(sTarget, 3);
  sparkGeo.setAttribute('aStart', startAttr);
  sparkGeo.setAttribute('aDir', new BufferAttribute(sDir, 3));
  sparkGeo.setAttribute('aTarget', targetAttr);
  const sparkU = { uTime: { value: 0 }, uSize: { value: 1 }, uColor: { value: new Color(0.7, 0.95, 1.0) } };
  const sparks = new Points(
    sparkGeo,
    additive({
      uniforms: sparkU,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uSize;
        uniform vec3 uColor;
        attribute float aStart; attribute vec3 aDir; attribute vec3 aTarget;
        varying vec3 vCol; varying float vB;
        void main() {
          float raw = (uTime - aStart) / 0.75;
          float alive = step(0.0, raw) * step(raw, 1.0);
          float t = clamp(raw, 0.0, 1.0);
          float e = t * t * (3.0 - 2.0 * t);
          vec3 a = aDir * 0.45;
          vec3 c = aDir * 2.3 + vec3(0.0, 0.6, 0.0);
          vec3 p = mix(mix(a, c, e), mix(c, aTarget, e), e);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (24.0 - 12.0 * t) * uSize * (13.0 / -mv.z) * alive;
          vB = smoothstep(0.0, 0.05, t) * (1.6 - t) * alive;
          vCol = mix(vec3(1.0), uColor, t);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: SPRITE_FRAG,
    }),
  );
  sparks.frustumCulled = false;
  scene.add(sparks);
  let nextSpark = 0;

  // ---- satellites ---------------------------------------------------------------------------
  interface Sat {
    spec: SatSpec;
    p0: Vector3;
    td: number;
    tr: number;
    state: 'flying' | 'locked' | 'failed';
    incl: number;
    node: number;
    phase: number;
    w: number;
    pos: Vector3;
    bright: number;
    locked: boolean;
    label: HTMLButtonElement;
    orbit: LineLoop;
    approach: Vector3 | null;
  }
  const MAXS = 12;
  const satPos = new Float32Array(MAXS * 3);
  const satB = new Float32Array(MAXS);
  const satCol = new Float32Array(MAXS * 3);
  const satGeo = new BufferGeometry();
  const satPosAttr = new BufferAttribute(satPos, 3);
  const satBAttr = new BufferAttribute(satB, 1);
  const satColAttr = new BufferAttribute(satCol, 3);
  satGeo.setAttribute('position', satPosAttr);
  satGeo.setAttribute('aB', satBAttr);
  satGeo.setAttribute('aCol', satColAttr);
  const satPoints = new Points(
    satGeo,
    additive({
      uniforms: { uPx: fieldU.uPx },
      vertexShader: `uniform float uPx; attribute float aB; attribute vec3 aCol; varying vec3 vCol; varying float vB;
        void main(){ vCol = aCol; vB = min(aB, 1.0); vec4 mv = modelViewMatrix*vec4(position,1.0);
          gl_PointSize = (12.0 + 10.0 * max(aB - 1.0, 0.0)) * uPx * (13.0 / -mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: SPRITE_FRAG,
    }),
  );
  satPoints.frustumCulled = false;
  scene.add(satPoints);
  const orbitMat = additive({
    uniforms: { uI: { value: 1 } },
    vertexShader: `attribute float aAng; uniform float uI; varying float vA;
      void main(){ vA = aAng; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(1.0, 0.9, 0.7, 0.05 + 0.1 * step(0.5, fract(vA * 30.0))); }`,
  });
  const orbitGeo = (() => {
    const n = 240;
    const pos = new Float32Array(n * 3);
    const ang = new Float32Array(n);
    for (let s = 0; s < n; s++) {
      const a = (s / n) * Math.PI * 2;
      pos.set([Math.cos(a) * ORBIT_R, 0, Math.sin(a) * ORBIT_R], s * 3);
      ang[s] = s / n;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aAng', new BufferAttribute(ang, 1));
    return g;
  })();
  let sats: Sat[] = [];
  let highlighted: number | null = null;
  let hovered: number | null = null;

  const orbitPoint = (s: Sat, out: Vector3, r = ORBIT_R) => {
    const a = s.phase;
    out.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    out.applyAxisAngle(X_AXIS, s.incl);
    out.applyAxisAngle(Y_AXIS, s.node);
    return out;
  };

  // ---- HTML labels: satellites, scan readouts, the shell ----------------------------------
  const shellLabel = document.createElement('div');
  shellLabel.className = 'cr-shell-label';
  o.labels.append(shellLabel);
  const scanSlots = Array.from({ length: 6 }, () => {
    const s = document.createElement('span');
    s.className = 'cr-scan';
    o.labels.append(s);
    return { el: s, idx: -1, t: -9, last: -1 };
  });
  let scanNext = 0;
  let scanSlot = 0;
  const labelled = o.data.items.map((_, i) => i);

  // ---- state ---------------------------------------------------------------------------------
  let mode: Mode = 'idle';
  let modeT = 0;
  const cur = { ...MODES.idle, lean: 0, pulse: 0, pulseR: 0, flicker: 0, flash: 0 };
  let listenUntil = -1;
  let head = 0;
  let beamAng = 0;
  let scopeH = 1, scopeL = 1, scopeHT = 1, scopeLT = 1;
  let shellR = shellRadius(8, o.data.chapters), shellRT = shellR;
  let spoilerCh: number | null = 8;
  let shellOn = 1, shellOnT = 1;
  let panel = false;
  const anchor = { ...coreAnchor(false) };
  let w = 1, h = 1;
  const tintCol = [TINTS[0][0].clone(), TINTS[0][1].clone()];
  const v3 = new Vector3();
  const v3b = new Vector3();

  function resize() {
    w = o.host.clientWidth || innerWidth;
    h = o.host.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    camera.aspect = w / h;
    const p = px();
    filU.uPx.value = p;
    fieldU.uPx.value = p;
    sparkU.uSize.value = p;
    // Phones: a narrower view needs a slightly wider lens so the field still frames the core.
    camera.fov = w < h ? 44 : 36;
    Object.assign(anchor, coreAnchor(panel, w, h));
  }

  function applyTier(t: Tier) {
    cfg = TIER_CFG[t];
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.dpr));
    filGeo.setDrawRange(0, cfg.filaments * MAX_SEG * 2);
    headGeo.setDrawRange(0, cfg.filaments);
    resize();
  }
  applyTier(o.tier);

  /** Camera with the core shifted to its anchor (off-axis projection, so nothing distorts). */
  function placeCamera() {
    const yaw = Math.sin(time * 0.05) * 0.12;
    const d = anchor.zoom;
    camera.position.set(Math.sin(yaw) * camBase.z * d, camBase.y * d + Math.sin(time * 0.07) * 0.2, Math.cos(yaw) * camBase.z * d);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    const e = camera.projectionMatrix.elements;
    e[8] = -(anchor.x - 0.5) * 2;
    e[9] = (anchor.y - 0.5) * 2;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
    bgMat.uniforms.uCenter.value = [anchor.x, 1 - anchor.y];
    bgMat.uniforms.uAspect.value = w / h;
  }

  function toScreen(p: Vector3): [number, number, boolean] {
    v3b.copy(p).project(camera);
    return [(v3b.x * 0.5 + 0.5) * w, (-v3b.y * 0.5 + 0.5) * h, v3b.z < 1];
  }

  /** World point at the core's depth under a screen point. */
  const tmpDir = new Vector3();
  const tmpN = new Vector3();
  function fromScreen(x: number, y: number, out: Vector3) {
    tmpDir.set((x / w) * 2 - 1, -(y / h) * 2 + 1, 0.5).unproject(camera).sub(camera.position).normalize();
    tmpN.copy(camera.position).normalize();
    const t = -camera.position.dot(tmpN) / tmpDir.dot(tmpN);
    return out.copy(camera.position).addScaledVector(tmpDir, t);
  }

  const approach = (c: number, t: number, rate: number, dt: number) => c + (t - c) * (1 - Math.exp(-rate * dt));

  function updateSats(dt: number) {
    sats.forEach((s, i) => {
      // A satellite under the pointer (or with its card open) holds still so it can be clicked.
      s.phase += s.w * dt * (hovered === s.spec.n || highlighted === s.spec.n ? 0 : 1);
      const u = Math.min(1, (time - s.td) / 1.7);
      const e = u * u * (3 - 2 * u);
      if (s.state === 'failed') {
        // Rise toward the core, hesitate, then fall back into the field.
        if (!s.approach) s.approach = s.pos.clone();
        const back = Math.min(1, Math.max(0, (time - Math.max(s.tr, s.td + 1.1)) / 2.4));
        const eb = back * back * (3 - 2 * back);
        orbitPoint(s, v3, ORBIT_R + 0.9);
        const rise = v3.clone().lerp(s.p0, 1 - e);
        s.pos.copy(rise.lerp(s.p0, eb));
        s.bright = approach(s.bright, 0.35 * (1 - eb) + 0.08, 3, dt);
      } else {
        orbitPoint(s, v3);
        const ctrl = v3b.copy(s.p0).multiplyScalar(0.55).add(new Vector3(0, 1.4, 0));
        const a = s.p0.clone().lerp(ctrl, e);
        const b = ctrl.clone().lerp(v3, e);
        s.pos.copy(a.lerp(b, e));
        const flash = s.locked ? Math.max(0, 1 - (time - (s.td + 1.7)) / 0.8) : 0;
        s.bright = 1 + flash * 1.5 + (highlighted === s.spec.n ? 0.8 : 0);
        if (u >= 1 && s.state === 'locked' && !s.locked) {
          s.locked = true;
          o.onLock(s.spec.n, true);
        }
      }
      const orbitOn = s.state === 'locked' ? Math.min(1, Math.max(0, (time - s.td - 1.2) / 1)) : 0;
      s.orbit.visible = orbitOn > 0.01;
      satPos.set([s.pos.x, s.pos.y, s.pos.z], i * 3);
      satB[i] = s.bright;
      const amber = s.state === 'failed';
      satCol.set(amber ? [1, 0.62, 0.25] : [1, 0.93, 0.78], i * 3);
    });
    for (let i = sats.length; i < MAXS; i++) satB[i] = 0;
    satPosAttr.needsUpdate = satBAttr.needsUpdate = satColAttr.needsUpdate = true;
    satGeo.setDrawRange(0, sats.length);
  }

  function updateLabels() {
    for (const s of sats) {
      const [x, y, vis] = toScreen(s.pos);
      const show = vis && (s.state !== 'failed' || s.bright > 0.15) && time - s.td > 0.35;
      s.label.hidden = !show;
      if (show) s.label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      s.label.classList.toggle('is-locked', s.locked);
      s.label.classList.toggle('is-failed', s.state === 'failed');
      s.label.classList.toggle('is-active', highlighted === s.spec.n);
    }
    // Shell label: on the silhouette, upper right.
    const showShell = shellOn > 0.5;
    shellLabel.hidden = !showShell;
    if (showShell) {
      v3.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(shellR * 0.7);
      v3.add(v3b.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(shellR * 0.7));
      const [sx, y] = toScreen(v3);
      const x = Math.min(sx, w - 150);
      shellLabel.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      shellLabel.textContent = spoilerCh === null ? '阅读进度 · 已读完' : `阅读进度 CH-${String(spoilerCh).padStart(2, '0')}`;
      shellLabel.classList.toggle('is-flash', cur.flash > 0.2);
    }
    for (const s of scanSlots) {
      if (s.idx < 0) continue;
      const age = time - s.t;
      if (age > 1.6 || cur.beam < 0.3) {
        s.el.style.opacity = '0';
        s.idx = -1;
        continue;
      }
      v3.fromArray(fieldPos, s.idx * 3);
      const [x, y] = toScreen(v3);
      s.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      s.el.style.opacity = String(Math.min(1, age * 6) * Math.max(0, 1 - age / 1.6));
    }
  }

  /** While the beam sweeps, flash the names of real evidence points it passes. */
  function scan() {
    if (cur.beam < 0.5 || time < scanNext) return;
    scanNext = time + 0.2;
    let best = -1;
    let bestD = 0.12;
    for (const i of labelled) {
      if (hidden[i]) continue;
      const k = kinds[i];
      if (k === 0 && (scopeHT < 0.5 || radii[i] > shellRT)) continue;
      if (k !== 0 && scopeLT < 0.5) continue;
      if (scanSlots.some((s) => s.idx === i)) continue;
      const y = fieldPos[i * 3 + 1], z = fieldPos[i * 3 + 2];
      const a = Math.atan2(-y * SIN_T + z * COS_T, fieldPos[i * 3]);
      const d = (((beamAng - a) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const score = d - (k === 1 ? 0.06 : 0);
      if (score < bestD) {
        bestD = score;
        best = i;
      }
    }
    if (best < 0) return;
    const slot = scanSlots[scanSlot++ % scanSlots.length];
    slot.idx = best;
    slot.last = best;
    slot.t = time;
    slot.el.textContent = o.data.items[best].t;
    slot.el.dataset.k = o.data.items[best].k;
    slot.el.classList.add('is-on');
  }

  function advance(dt: number) {
    dt = Math.min(dt, 0.1);
    time += dt;
    modeT += dt;
    if (mode === 'listening' && time > listenUntil) setMode('idle');
    const t = MODES[mode];
    cur.speed = approach(cur.speed, t.speed, 2.2, dt);
    cur.fold = approach(cur.fold, t.fold, 2.6, dt);
    cur.spin = approach(cur.spin, t.spin, 1.6, dt);
    cur.beam = approach(cur.beam, t.beam, 3, dt);
    cur.stride = approach(cur.stride, t.stride, 2, dt);
    cur.heart = approach(cur.heart, t.heart, 2.5, dt);
    cur.lean = approach(cur.lean, mode === 'listening' ? 1 : 0, 3, dt);
    cur.pulse = approach(cur.pulse, 0, 2.2, dt);
    cur.pulseR += dt * 2.2;
    cur.flash = approach(cur.flash, 0, 1.1, dt);
    // Error: one sharp flicker, then dim.
    let gain = approach(cur.gain, t.gain, 2.5, dt);
    cur.gain = gain;
    if (mode === 'error' && modeT < 0.7) gain *= modeT < 0.08 ? 2.2 : modeT < 0.16 ? 0.1 : modeT < 0.24 ? 1.6 : modeT < 0.34 ? 0.15 : 1;
    const target = TINTS[t.tint];
    tintCol[0].lerp(target[0], 1 - Math.exp(-2.5 * dt));
    tintCol[1].lerp(target[1], 1 - Math.exp(-2.5 * dt));

    head = (head + cur.speed * dt) % TN;
    filU.uHead.value = head;
    filU.uTime.value = time;
    filU.uStride.value = cur.stride;
    filU.uFold.value = cur.fold;
    filU.uLean.value = cur.lean;
    filU.uPulse.value = cur.pulse;
    filU.uPulseR.value = cur.pulseR;
    filU.uBreath.value = Math.sin(time * 0.85) * (mode === 'insufficient' || mode === 'refused' ? 0.05 : 0.03);
    filU.uGain.value = gain;
    filU.uColA.value.copy(tintCol[0]);
    filU.uColB.value.copy(tintCol[1]);
    heartU.uColor.value.copy(tintCol[0]);
    heartU.uI.value = cur.heart * gain * (0.85 + 0.15 * Math.sin(time * 1.7));
    glassU.uI.value = 0.6 + 0.4 * Math.min(1.2, gain);
    glassU.uColor.value.copy(tintCol[0]).lerp(tintCol[1], 0.4);
    glassU.uTime.value = time;
    ringU.uI.value = Math.min(1.3, 0.55 + 0.45 * gain + cur.beam * 0.3);
    ringU.uColor.value.copy(tintCol[0]);
    rings.forEach((r, i) => (r.line.rotation.y += r.dir * cur.spin * (1 + i * 0.35) * dt));

    beamAng = (beamAng + dt * (0.6 + cur.beam * 1.6)) % (Math.PI * 2);
    beamU.uBeam.value = beamAng;
    beamU.uOn.value = cur.beam;
    blade.visible = cur.beam > 0.01;
    scopeH = approach(scopeH, scopeHT, 3, dt);
    scopeL = approach(scopeL, scopeLT, 3, dt);
    shellR = approach(shellR, shellRT, 4, dt);
    shellOn = approach(shellOn, shellOnT, 3, dt);
    fieldU.uShell.value = shellR;
    fieldU.uScopeH.value = scopeH;
    fieldU.uScopeL.value = scopeL;
    fieldU.uBeam.value = beamAng;
    fieldU.uBeamOn.value = cur.beam;
    fieldU.uTime.value = time;
    fieldU.uFlash.value = Math.max(cur.flash, mode === 'refused' ? 0.35 : 0);
    fieldU.uDim.value = mode === 'error' ? 0.4 : 1;
    shell.scale.setScalar(shellR);
    shellU.uI.value = shellOn * (mode === 'error' ? 0.4 : 1);
    shellU.uFlash.value = cur.flash;
    shell.visible = shellOn > 0.01;
    sparkU.uTime.value = time;
    sparkU.uColor.value.copy(tintCol[0]);

    const goal = coreAnchor(panel, w, h);
    anchor.x = approach(anchor.x, goal.x, 3, dt);
    anchor.y = approach(anchor.y, goal.y, 3, dt);
    anchor.zoom = approach(anchor.zoom, goal.zoom, 3, dt);
    placeCamera();
    updateSats(dt);
    scan();
    updateLabels();
  }

  function setMode(m: Mode) {
    if (m === 'listening') listenUntil = time + 2.2;
    if (m === mode) return;
    if (m === 'refused') cur.flash = 1;
    mode = m;
    modeT = 0;
  }

  function render() {
    renderer.info.reset();
    renderer.render(scene, camera);
  }

  function removeSats() {
    for (const s of sats) {
      s.label.remove();
      scene.remove(s.orbit);
      hidden[s.spec.from] = 0;
    }
    hideAttr.needsUpdate = true;
    sats = [];
  }

  const view: Core3D = {
    canvas,
    setMode,
    keystroke() {
      cur.pulse = 1;
      cur.pulseR = 0.1;
      setMode('listening');
    },
    spark(x, y) {
      const i = nextSpark++ % SPARKS;
      fromScreen(x, y, v3);
      sTarget.set([v3.x, v3.y, v3.z], i * 3);
      sStart[i] = time;
      // Whole-array uploads: 640 floats, and partial ranges proved unreliable here.
      startAttr.needsUpdate = true;
      targetAttr.needsUpdate = true;
    },
    detach(specs) {
      removeSats();
      const r = rng(31);
      sats = specs.slice(0, MAXS).map((spec, i) => {
        const label = document.createElement('button');
        label.type = 'button';
        label.className = 'cr-sat';
        label.dataset.n = String(spec.n);
        label.innerHTML = '<i></i><span></span>';
        label.querySelector('span')!.textContent = spec.label;
        label.hidden = true;
        label.addEventListener('click', () => o.onSatellite(spec.n, label, false));
        label.addEventListener('pointerenter', (e) => {
          hovered = spec.n;
          if (e.pointerType === 'mouse') o.onSatellite(spec.n, label, true);
        });
        label.addEventListener('pointerleave', () => hovered === spec.n && (hovered = null));
        o.labels.append(label);
        const orbit = new LineLoop(orbitGeo, orbitMat);
        const s: Sat = {
          spec,
          p0: new Vector3().fromArray(fieldPos, spec.from * 3),
          td: time + i * 0.28,
          tr: Infinity,
          state: 'flying',
          incl: (i % 2 ? -1 : 1) * (0.35 + r() * 0.5),
          node: r() * Math.PI * 2,
          phase: (i / specs.length) * Math.PI * 2 + 0.6,
          w: 0.12 + i * 0.03,
          pos: new Vector3(),
          bright: 1,
          locked: false,
          label,
          orbit,
          approach: null,
        };
        orbit.rotation.set(0, 0, 0);
        orbit.rotateY(s.node);
        orbit.rotateX(s.incl);
        orbit.visible = false;
        scene.add(orbit);
        hidden[spec.from] = 1;
        return s;
      });
      hideAttr.needsUpdate = true;
    },
    resolve(covered) {
      for (const s of sats) {
        s.state = covered ? 'locked' : 'failed';
        s.tr = time;
        if (!covered) {
          o.onLock(s.spec.n, false);
          hidden[s.spec.from] = 0;
        }
      }
      hideAttr.needsUpdate = true;
    },
    clearSatellites: removeSats,
    probe() {
      const picks = [...new Set(scanSlots.map((s) => s.last).filter((i) => i >= 0))].slice(0, 3);
      view.detach(picks.map((from, k) => ({ n: k + 1, from, label: `候选 ${String(k + 1).padStart(2, '0')}` })));
      view.resolve(false);
    },
    setScope(s: ScopeKey) {
      scopeHT = s === 'library' ? 0 : 1;
      scopeLT = s === 'hpmor' ? 0.35 : 1;
      shellOnT = s === 'library' ? 0 : 1;
    },
    setSpoiler(ch) {
      spoilerCh = ch;
      shellRT = shellRadius(ch, o.data.chapters);
    },
    setLayout(open) {
      panel = open;
    },
    highlight(n) {
      highlighted = n;
    },
    advance,
    render,
    resize,
    setTier: applyTier,
    drawCalls: () => renderer.info.render.calls,
  };
  resize();
  advance(0.016);
  return view;
}

const X_AXIS = new Vector3(1, 0, 0);
const SIN_T = Math.sin(SWEEP_TILT), COS_T = Math.cos(SWEEP_TILT);
const Y_AXIS = new Vector3(0, 1, 0);
