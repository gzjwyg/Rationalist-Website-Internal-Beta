// Monolith glyphs: every glyph string is a stack of alpha-tested quads (one instance per layer)
// sampling the atlas, so the type has real thickness, casts real shadow-map shadows and lights
// per pixel. The front layer is the inked face; deeper layers only show at the silhouette, where
// the shader turns the blurred coverage gradient into a side normal.

import * as THREE from 'three';
import type { Rect } from './atlas.ts';

export interface GlyphItem {
  rect: Rect;
  /** Glyph height in world units. */
  size: number;
  /** Placement of the bottom-centre of the string's front face. */
  matrix: THREE.Matrix4;
  term: number;
  district: number;
}

export interface GlyphShared {
  uAtlas: { value: THREE.Texture };
  uTexel: { value: THREE.Vector2 };
  uOpen: { value: number };
  uDistricts: { value: number };
  uSel: { value: number };
  uReveal: { value: number };
  uTime: { value: number };
  uFocus: { value: number };
}

export interface GlyphOptions {
  layers: number;
  /** Extrusion depth as a fraction of the glyph height. */
  depth: number;
  face: THREE.ColorRepresentation;
  side: THREE.ColorRepresentation;
  /** Flat: a printed caption (one layer, no extrusion shading). */
  flat?: boolean;
  /** Ghost: the flagged avoided form, with glitch, crack and dissolve uniforms. */
  ghost?: boolean;
  shadow?: boolean;
  /** Close the gaps between layers with a short ray march (costlier fragments). */
  march?: boolean;
}

const VERT_PARS = /* glsl */ `
attribute vec4 aRect;
attribute vec4 aInfo; // layer fraction (0 = face), term, district, 1/size
uniform float uOpen, uDistricts, uSel, uReveal, uTime, uGlitch;
varying vec2 vAt;
varying float vLayer;
varying float vTerm;
#ifdef LX_MARCH
uniform float uLayerGap;
varying vec3 vPosL;
varying vec3 vCamL;
varying vec4 vRect;
#endif
float lxHash(float n) { return fract(sin(n) * 43758.5453); }
`;

const VERT_BEGIN = /* glsl */ `
vec3 transformed = vec3(position);
vAt = aRect.xy + uv * aRect.zw;
vLayer = aInfo.x;
vTerm = aInfo.y;
#ifdef LX_MARCH
// Camera in this layer's local frame (x, y in face units, z in world units), for the side march.
vPosL = position;
vRect = aRect;
vCamL = (inverse(modelMatrix * instanceMatrix) * vec4(cameraPosition, 1.0)).xyz;
vCamL.z *= aInfo.w; // z in glyph heights, like uLayerGap
#endif
// Opening: districts rise out of the floor one after another.
float lxStart = aInfo.z / max(uDistricts, 1.0) * 0.62;
float lxRise = smoothstep(lxStart, lxStart + 0.38, uOpen);
transformed.y -= (1.0 - lxRise) * 3.2 * aInfo.w;
// Correction: the approved slab assembles layer by layer, face last.
if (abs(aInfo.y - uSel) < 0.5) {
  float a = clamp((uReveal - (1.0 - aInfo.x) * 0.35) / 0.65, 0.0, 1.0);
  if (a <= 0.0) transformed *= 0.0;
  transformed.z += (1.0 - a) * (1.0 - a) * 1.8;
}
#ifdef LX_GHOST
// Misregistered layers: each slips sideways on its own rhythm.
float lxStep = floor(uTime * 14.0);
float lxJ = lxHash(aInfo.x * 31.7 + lxStep * 1.3) - 0.5;
transformed.x += lxJ * uGlitch * 0.09 * step(0.55, lxHash(aInfo.x * 7.1 + lxStep));
transformed.y += (lxHash(aInfo.x * 3.3 + lxStep * 2.1) - 0.5) * uGlitch * 0.03;
#endif
`;

const FRAG_PARS = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec2 uTexel;
uniform vec3 uFace, uSide;
uniform float uTime, uGlitch, uCrack, uDissolve, uSel, uFocus;
varying vec2 vAt;
varying float vLayer;
varying float vTerm;
#ifdef LX_MARCH
uniform float uLayerGap;
varying vec3 vPosL;
varying vec3 vCamL;
varying vec4 vRect;
#endif
vec2 lxGrad;
float lxEdge;
float lxN(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
`;

const FRAG_MASK = /* glsl */ `
vec4 lxS = texture2D(uAtlas, vAt);
float lxM = lxS.r;
#ifdef LX_GHOST
// A jagged crack across the slab, and a dissolve into grains.
vec2 lxL = (vAt - vec2(0.5)) / uTexel;
float lxC = abs(fract(vAt.x / uTexel.x * 0.004 + sin(vAt.y / uTexel.y * 0.09) * 0.08) - 0.5);
if (uCrack > 0.0 && lxC < 0.018 * uCrack) discard;
if (lxN(floor(vAt / uTexel / 3.0)) < uDissolve) discard;
#endif
#ifdef LX_FLAT
// Printed captions: smooth coverage instead of a hard cut, so thin strokes survive minification.
if (lxM < 0.04) discard;
float lxA = smoothstep(0.08, 0.55, lxM);
#endif
bool lxSideHit = false;
#ifdef LX_MARCH
// Side march: where this layer misses, walk the view ray through the slice of solid between this
// layer and the next one behind it; a hit there is the extrusion's side wall, so the stack reads
// as one solid instead of a staircase of cards at steep angles.
if (lxM < 0.5 && uLayerGap > 0.0 && vLayer < 0.999) {
  vec3 lxD = vPosL - vCamL;
  float lxDz = abs(lxD.z);
  if (lxDz > 1e-4 && lxD.z < 0.0) {
    vec2 lxStepUv = lxD.xy / lxDz * uLayerGap;
    vec2 lxPx = lxStepUv * vRect.zw / uTexel;
    if (dot(lxPx, lxPx) > 1.0) {
      for (int i = 1; i <= 4; i++) {
        vec2 lxU = vPosL.xy + lxStepUv * (float(i) * 0.25);
        if (lxU.x < 0.0 || lxU.y < 0.0 || lxU.x > 1.0 || lxU.y > 1.0) break;
        if (texture2D(uAtlas, vRect.xy + lxU * vRect.zw).r >= 0.5) { lxSideHit = true; break; }
      }
    }
  }
}
#endif
if (lxM < 0.5 && !lxSideHit) {
#ifndef LX_FLAT
  discard;
#endif
}
lxEdge = lxSideHit ? 1.0 : 1.0 - smoothstep(0.5, 0.72, lxM);
#ifdef LX_FLAT
diffuseColor.rgb = uFace;
diffuseColor.a *= lxA;
#else
float lxGx = texture2D(uAtlas, vAt + vec2(uTexel.x * 2.0, 0.0)).g - texture2D(uAtlas, vAt - vec2(uTexel.x * 2.0, 0.0)).g;
float lxGy = texture2D(uAtlas, vAt + vec2(0.0, uTexel.y * 2.0)).g - texture2D(uAtlas, vAt - vec2(0.0, uTexel.y * 2.0)).g;
lxGrad = vec2(lxGx, lxGy);
bool lxFront = vLayer < 0.001 && !lxSideHit;
diffuseColor.rgb = lxFront ? mix(uFace, uSide, lxEdge * 0.35) : uSide * (1.0 - vLayer * 0.22);
#ifdef LX_GHOST
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), step(0.93, lxN(vec2(floor(vAt.y / uTexel.y / 4.0), floor(uTime * 20.0)))) * uGlitch * 0.8);
#endif
// Focus: other monoliths fade back to pale grey while one term is under calibration.
if (vTerm >= 0.0 && abs(vTerm - uSel) > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9), uFocus * 0.72);
#endif
`;

const FRAG_NORMAL = /* glsl */ `
#ifndef LX_FLAT
{
  vec3 lxSide = -(lxGrad.x * vTx + lxGrad.y * vTy);
  float lxLen = length(lxSide);
  vec3 lxSn = lxLen > 1e-4 ? lxSide / lxLen : normal;
  if (lxSideHit) normal = normalize(mix(lxSn, normal, 0.3));
  else if (vLayer < 0.001) normal = normalize(mix(normal, lxSn, lxEdge * 0.75));
  else normal = normalize(mix(lxSn, normal, 0.12));
}
#endif
`;

export function createGlyphShared(tex: THREE.Texture, w: number, h: number, districts: number): GlyphShared {
  return {
    uAtlas: { value: tex },
    uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
    uOpen: { value: 1 },
    uDistricts: { value: districts },
    uSel: { value: -1 },
    uReveal: { value: 1 },
    uTime: { value: 0 },
    uFocus: { value: 0 },
  };
}

export interface GlyphMesh {
  mesh: THREE.InstancedMesh;
  ghost: { uGlitch: { value: number }; uCrack: { value: number }; uDissolve: { value: number } };
  /** Moves item i (all its layers) to a new placement. */
  place(i: number, m: THREE.Matrix4): void;
  dispose(): void;
}

export function createGlyphMesh(items: GlyphItem[], shared: GlyphShared, o: GlyphOptions): GlyphMesh {
  const L = o.flat ? 1 : Math.max(2, o.layers);
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.translate(0.5, 0.5, 0);
  const n = items.length * L;
  const rect = new Float32Array(n * 4);
  const info = new Float32Array(n * 4);
  const own = {
    uFace: { value: new THREE.Color(o.face) },
    uSide: { value: new THREE.Color(o.side) },
    uGlitch: { value: 0 },
    uCrack: { value: 0 },
    uDissolve: { value: 0 },
    uLayerGap: { value: o.flat ? 0 : o.depth / (Math.max(2, o.layers) - 1) },
  };
  const uniforms = { ...shared, ...own };
  const defines: Record<string, string> = {};
  if (o.flat) defines.LX_FLAT = '';
  if (o.ghost) defines.LX_GHOST = '';
  if (o.march && !o.flat) defines.LX_MARCH = '';

  const mat = new THREE.MeshStandardMaterial({ roughness: o.flat ? 0.9 : 0.62, metalness: 0, side: THREE.DoubleSide, transparent: !!o.flat, depthWrite: !o.flat });
  mat.defines = defines;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = (VERT_PARS + 'varying vec3 vTx; varying vec3 vTy;\n' + s.vertexShader)
      .replace('#include <begin_vertex>', VERT_BEGIN)
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
        vTx = normalize(normalMatrix * mat3(instanceMatrix) * vec3(1.0, 0.0, 0.0));
        vTy = normalize(normalMatrix * mat3(instanceMatrix) * vec3(0.0, 1.0, 0.0));`,
      );
    s.fragmentShader = (FRAG_PARS + 'varying vec3 vTx; varying vec3 vTy;\n' + s.fragmentShader)
      .replace('#include <map_fragment>', FRAG_MASK)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_NORMAL);
  };
  mat.customProgramCacheKey = () => `lx-glyph-${o.flat ? 'f' : ''}${o.ghost ? 'g' : ''}${defines.LX_MARCH !== undefined ? 'm' : ''}`;

  const depth = new THREE.MeshDepthMaterial();
  depth.defines = defines;
  depth.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = (VERT_PARS + s.vertexShader).replace('#include <begin_vertex>', VERT_BEGIN);
    s.fragmentShader = (FRAG_PARS + s.fragmentShader).replace(
      '#include <alphatest_fragment>',
      `vec4 lxS = texture2D(uAtlas, vAt);
      #ifdef LX_GHOST
      if (lxN(floor(vAt / uTexel / 3.0)) < uDissolve) discard;
      #endif
      if (lxS.r < 0.5) discard;`,
    );
  };
  depth.customProgramCacheKey = () => `lx-depth-${o.ghost ? 'g' : ''}`;

  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.customDepthMaterial = depth;
  mesh.castShadow = !!o.shadow;
  mesh.receiveShadow = !o.ghost;
  mesh.frustumCulled = false;

  const tmp = new THREE.Matrix4();
  const lay = new THREE.Matrix4();
  function place(i: number, m: THREE.Matrix4) {
    const it = items[i];
    const w = it.rect.aspect * it.size;
    for (let k = 0; k < L; k++) {
      const f = L === 1 ? 0 : k / (L - 1);
      lay.makeScale(w, it.size, 1).setPosition(-w / 2, 0, -o.depth * it.size * f);
      tmp.multiplyMatrices(m, lay);
      mesh.setMatrixAt(i * L + k, tmp);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  items.forEach((it, i) => {
    for (let k = 0; k < L; k++) {
      const j = (i * L + k) * 4;
      rect.set(it.rect.uv, j);
      info[j] = L === 1 ? 0 : k / (L - 1);
      info[j + 1] = it.term;
      info[j + 2] = it.district;
      info[j + 3] = 1 / it.size;
    }
    place(i, it.matrix);
  });
  geo.setAttribute('aRect', new THREE.InstancedBufferAttribute(rect, 4));
  geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));

  return {
    mesh,
    ghost: own,
    place,
    dispose() {
      geo.dispose();
      mat.dispose();
      depth.dispose();
    },
  };
}
