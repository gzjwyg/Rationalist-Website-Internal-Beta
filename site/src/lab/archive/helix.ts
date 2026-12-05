// The Glass Helix: 120 glass slabs on two strands rising out of a reflective floor.
// Lazy-loaded after the veil paints. Owns the camera rig (scroll / drag / keys with inertia and
// spring settling), hover picking, the filter re-layout and the open-card flight + wipe.

import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  Curve,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LineSegments,
  Matrix4,
  Mesh,
  ACESFilmicToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Quaternion,
  Ray,
  Box3,
  Scene,
  ShaderMaterial,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Material } from 'three';
import type { ArchiveItem } from './data.ts';
import { CELL_H, CELL_W, COLS, drawAtlas } from './face.ts';
import * as S from './shaders.ts';
import type { ArchiveView, CardRect, IntroOptions, OpenOptions, ViewCallbacks } from './shared.ts';
import { DTHETA, DY, RADIUS, SLAB_H, SLAB_T, SLAB_W, SLOTS, Y0, elevation, homeSlots } from './shared.ts';
import type { Tier } from '../types.ts';
import { pacer } from '../pace.ts';

export interface HelixOptions extends ViewCallbacks {
  host: HTMLElement;
  tag: HTMLElement;
  items: ArchiveItem[];
  tier: Tier;
  frozen: boolean;
  autoTier: boolean;
  onProgress(p: number, stage: string): void;
}

export interface Helix extends ArchiveView {
  openFront(): void;
  /** Screen circle of an item's slab (CSS px); with no id, of the real item nearest the camera on the front strand. */
  screenCircle(id?: string): { x: number; y: number; r: number } | null;
  skipIntro(): void;
  intro(opts?: IntroOptions): void;
  isOpen(): boolean;
}

const SETTINGS: Record<Tier, { dpr: number; dust: number; aa: boolean }> = {
  medium: { dpr: 1.5, dust: 500, aa: true },
  low: { dpr: 1, dust: 180, aa: false },
};

const N = SLOTS * 2;
const PI = Math.PI;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const easeOut = (u: number) => 1 - Math.pow(1 - u, 4);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

/** Four strips around a w×h rectangle at depth z; aE runs -1..1 across each strip. */
function frameGeometry(w: number, h: number, z: number, g: number): BufferGeometry {
  const pos: number[] = [], e: number[] = [], idx: number[] = [];
  const strip = (x0: number, y0: number, x1: number, y1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const tx = (x1 - x0) / len, ty = (y1 - y0) / len, nx = -ty, ny = tx;
    const b = pos.length / 3;
    const ax = x0 - tx * g, ay = y0 - ty * g, bx = x1 + tx * g, by = y1 + ty * g;
    pos.push(ax - nx * g, ay - ny * g, z, ax + nx * g, ay + ny * g, z, bx - nx * g, by - ny * g, z, bx + nx * g, by + ny * g, z);
    e.push(-1, 1, -1, 1);
    idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  };
  const x = w / 2, y = h / 2;
  strip(-x, -y, x, -y);
  strip(x, -y, x, y);
  strip(x, y, -x, y);
  strip(-x, y, -x, -y);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('aE', new Float32BufferAttribute(e, 1));
  geo.setIndex(idx);
  return geo;
}

class HelixCurve extends Curve<Vector3> {
  constructor(private r: number, private phase: number) {
    super();
  }
  getPoint(t: number, target = new Vector3()) {
    const k = t * (SLOTS - 1) - 2;
    const a = k * DTHETA + this.phase;
    return target.set(this.r * Math.sin(a), Y0 + k * DY, this.r * Math.cos(a));
  }
}

export async function createHelix(o: HelixOptions): Promise<Helix> {
  const { items, frozen } = o;
  let tier = o.tier;
  let cfg = SETTINGS[tier];

  o.onProgress(0.55, 'RENDERER');
  await nextFrame();
  const renderer = new WebGLRenderer({ antialias: cfg.aa, powerPreference: 'high-performance', preserveDrawingBuffer: frozen });
  const BG = new Color('#030406');
  renderer.setClearColor(BG, 1);
  renderer.info.autoReset = false;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.dpr));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.domElement.className = 'ar-canvas';
  o.host.prepend(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.1, 400);

  // Shared uniform objects: every material reads the same time, haze and scene dimmer.
  const U = { uTime: { value: frozen ? 18 : 0 }, uFog: { value: 0.032 }, uDim: { value: 1 } };
  const mat = (vertexShader: string, fragmentShader: string, extra: Record<string, { value: unknown }> = {}, opts: Partial<ShaderMaterial> = {}) =>
    Object.assign(new ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...U, ...extra } }), opts);

  // ---- Architecture: wall, floor, shafts, dust ------------------------------------------
  o.onProgress(0.65, 'ARCHITECTURE');
  await nextFrame();
  const wall = new Mesh(new CylinderGeometry(70, 70, 240, 96, 1, true), mat(S.FLOOR_VERT, S.WALL_FRAG, {}, { side: BackSide }));
  wall.position.y = 40;
  scene.add(wall);

  const floorMat = mat(S.FLOOR_VERT, S.FLOOR_FRAG, {}, { transparent: true, depthWrite: false });
  const floor = new Mesh(new CircleGeometry(72, 96).rotateX(-PI / 2), floorMat);
  floor.renderOrder = 2;
  scene.add(floor);

  const additive = { transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide };
  const shafts = new Group();
  const shaftMain = new Mesh(new CylinderGeometry(1.1, 9.5, 58, 48, 1, true), mat(S.SHAFT_VERT, S.SHAFT_FRAG, { uStrength: { value: 0.3 } }, additive));
  shaftMain.position.y = 29;
  shafts.add(shaftMain);
  const thin = new CylinderGeometry(0.4, 2.6, 64, 24, 1, true);
  const shaftMat = mat(S.SHAFT_VERT, S.SHAFT_FRAG, { uStrength: { value: 0.18 } }, additive);
  for (const [x, z, rz, rx] of [[-15, -8, -0.32, 0.1], [17, -12, 0.28, -0.12], [-6, -22, -0.12, 0.3]]) {
    const s = new Mesh(thin, shaftMat);
    s.position.set(x, 28, z);
    s.rotation.set(rx, 0, rz);
    shafts.add(s);
  }
  shafts.children.forEach((m) => (m.renderOrder = 8));
  scene.add(shafts);

  const dustScale = { value: 800 };
  const dustMat = mat(S.DUST_VERT, S.DUST_FRAG, { uScale: dustScale }, { transparent: true, depthWrite: false, blending: AdditiveBlending });
  let dust: Points | null = null;
  function buildDust(count: number) {
    if (dust) {
      scene.remove(dust);
      dust.geometry.dispose();
    }
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const p: number[] = [], s: number[] = [];
    for (let i = 0; i < count; i++) {
      const r = Math.sqrt(rnd()) * 16, a = rnd() * PI * 2;
      p.push(Math.sin(a) * r, rnd() * 40, Math.cos(a) * r);
      s.push(rnd());
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(p, 3));
    g.setAttribute('aSeed', new Float32BufferAttribute(s, 1));
    dust = new Points(g, dustMat);
    dust.frustumCulled = false;
    dust.renderOrder = 9;
    scene.add(dust);
  }
  buildDust(cfg.dust);

  // ---- Helix: slabs, edges, faces (three instanced meshes sharing one matrix buffer) -------
  o.onProgress(0.75, 'ARCHIVE · ' + items.length + ' + ' + (N - items.length) + ' RESERVED');
  await nextFrame();
  const { canvas: atlasCanvas, rows } = drawAtlas(items);
  const atlas = new CanvasTexture(atlasCanvas);
  atlas.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const slabItem = new Int16Array(N).fill(-1);
  const itemSlab = homeSlots(items).map((k, i) => items[i].strand * SLOTS + k);
  itemSlab.forEach((s, i) => (slabItem[s] = i));
  const strandOf = (s: number) => (s >= SLOTS ? 1 : 0);
  const slotOf = (s: number) => s % SLOTS;
  const homeAngle = (s: number) => slotOf(s) * DTHETA + strandOf(s) * PI;

  const matrices = new InstancedBufferAttribute(new Float32Array(N * 16), 16);
  const slabState = new InstancedBufferAttribute(new Float32Array(N * 4), 4);
  const cells = new InstancedBufferAttribute(new Float32Array(N), 1);
  for (let s = 0; s < N; s++) cells.setX(s, slabItem[s] >= 0 ? slabItem[s] : items.length);
  const tints = new InstancedBufferAttribute(new Float32Array(N * 3).fill(1), 3);

  const slabGeo = new BoxGeometry(SLAB_W, SLAB_H, SLAB_T);
  slabGeo.setAttribute('aSlab', slabState);
  const edgeGeo = frameGeometry(SLAB_W, SLAB_H, SLAB_T / 2 + 0.006, 0.06);
  edgeGeo.setAttribute('aSlab', slabState);
  const faceGeo = new PlaneGeometry(SLAB_W * 0.97, SLAB_H * 0.97).translate(0, 0, SLAB_T / 2 + 0.004);
  faceGeo.setAttribute('aSlab', slabState);
  faceGeo.setAttribute('aCell', cells);

  const size = { value: new Vector2(SLAB_W, SLAB_H) };
  const glass = mat(S.GLASS_VERT, S.GLASS_FRAG, { uSize: size, uSlab: { value: [0, 1, 1, 0] } }, { transparent: true, depthWrite: false, side: DoubleSide });
  const edgeMat = mat(S.EDGE_VERT, S.EDGE_FRAG, { uWidth: { value: 0.06 }, uSlab: { value: [0, 1, 1, 0] } }, additive);
  const faceMat = mat(S.FACE_VERT, S.FACE_FRAG, { uAtlas: { value: atlas }, uGrid: { value: new Vector2(COLS, rows) }, uWipe: { value: 0 } }, { transparent: true, depthWrite: false });

  const helixRoot = new Group();
  const mirrorRoot = new Group();
  mirrorRoot.scale.y = -1;
  scene.add(helixRoot, mirrorRoot);

  const instanced = (geo: BufferGeometry, m: Material, order: number) => {
    const mesh = new InstancedMesh(geo, m, N);
    mesh.instanceMatrix = matrices;
    mesh.instanceColor = tints;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return mesh;
  };
  const slabs = instanced(slabGeo, glass, 3);
  const edges = instanced(edgeGeo, edgeMat, 5);
  const faces = instanced(faceGeo, faceMat, 4);
  const mSlabs = instanced(slabGeo, glass, 1);
  const mEdges = instanced(edgeGeo, edgeMat, 1);
  const mFaces = instanced(faceGeo, faceMat, 1);
  helixRoot.add(slabs, faces, edges);
  mirrorRoot.add(mSlabs, mFaces, mEdges);

  // Spine, backbone rails and the rack rods that hold each slab.
  const glow = (c: [number, number, number]) => mat(S.FLOOR_VERT, S.GLOW_FRAG, { uColor: { value: new Color(...c) } }, { transparent: true, depthWrite: false, blending: AdditiveBlending });
  const spine = new Mesh(new CylinderGeometry(0.025, 0.025, 46, 6, 1, true).translate(0, 23, 0), glow([0.42, 0.56, 0.68]));
  const spineHalo = new Mesh(new CylinderGeometry(0.3, 0.3, 46, 16, 1, true).translate(0, 23, 0), mat(S.SHAFT_VERT, S.SHAFT_FRAG, { uStrength: { value: 0.18 } }, additive));
  const railMat = glow([0.32, 0.48, 0.6]);
  const rails = [0, PI].map((ph) => new Mesh(new TubeGeometry(new HelixCurve(RADIUS - 1.25, ph), 700, 0.012, 4, false), railMat));
  const rodPts: number[] = [];
  for (let s = 0; s < N; s++) {
    const a = homeAngle(s), y = elevation(slotOf(s));
    for (const r of [RADIUS - 1.25, RADIUS - SLAB_T]) rodPts.push(r * Math.sin(a), y, r * Math.cos(a));
  }
  const rods = new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(rodPts, 3)), glow([0.1, 0.15, 0.19]));
  for (const m of [spine, spineHalo, ...rails, rods]) {
    // Drawn before the glass, so the slabs veil the structure behind them.
    m.renderOrder = 2.5;
    helixRoot.add(m);
    const copy = m.clone();
    copy.renderOrder = 1;
    mirrorRoot.add(copy);
  }

  // ---- Hero slab: the one that flies out and decrypts -----------------------------------
  const hero = new Group();
  hero.visible = false;
  const heroSlab = { value: [0, 1, 1, 0] };
  const heroDim = { value: 1 };
  const heroWipe = { value: 0 };
  const heroCell = { value: 0 };
  const heroKeep = { value: 0 };
  const heroGlint = { value: new Vector3(0.5, 0.5, 0) };
  const heroGlass = mat(S.GLASS_VERT, S.GLASS_FRAG, { uSize: size, uSlab: heroSlab, uDim: heroDim }, { transparent: true, depthWrite: false, side: DoubleSide });
  const heroEdgeWidth = { value: 0.06 };
  const heroEdge = mat(S.EDGE_VERT, S.EDGE_FRAG, { uWidth: heroEdgeWidth, uSlab: { value: [0.25, 1, 1, 0] }, uDim: heroDim }, additive);
  const heroFace = mat(S.FACE_VERT, S.HERO_FRAG, {
    uAtlas: { value: atlas },
    uGrid: { value: new Vector2(COLS, rows) },
    uCellIndex: heroCell,
    uWipe: heroWipe,
    uKeep: heroKeep,
    uSlab: heroSlab,
    uDim: heroDim,
    uTexel: { value: new Vector2(1 / (CELL_W * COLS), 1 / (CELL_H * rows)) },
    uGlint: heroGlint,
  }, { transparent: true, depthWrite: false });
  const heroParts = [new Mesh(slabGeo, heroGlass), new Mesh(faceGeo, heroFace), new Mesh(edgeGeo, heroEdge)];
  heroParts.forEach((m, i) => {
    m.renderOrder = 20 + i;
    m.frustumCulled = false;
    hero.add(m);
  });
  scene.add(hero);

  // ---- Per-slab layout state ---------------------------------------------------------------
  const cur = { ang: new Float32Array(N), y: new Float32Array(N), r: new Float32Array(N), dim: new Float32Array(N), glow: new Float32Array(N) };
  const tgt = { ang: new Float32Array(N), y: new Float32Array(N), r: new Float32Array(N), dim: new Float32Array(N) };
  const delay = new Float32Array(N);
  const hidden = new Uint8Array(N);
  for (let s = 0; s < N; s++) {
    cur.ang[s] = tgt.ang[s] = homeAngle(s);
    cur.y[s] = tgt.y[s] = elevation(slotOf(s));
    cur.r[s] = tgt.r[s] = RADIUS;
    cur.dim[s] = tgt.dim[s] = 1;
  }
  const slabMatrix = Array.from({ length: N }, () => new Matrix4());
  const tmpQ = new Quaternion();
  const tmpV = new Vector3();
  const one = new Vector3(1, 1, 1);
  const zero = new Vector3(0, 0, 0);
  const grow = new Vector3();
  const yAxis = new Vector3(0, 1, 0);

  let hovered = -1;
  let matched: Set<number> | null = null;
  /** Height of the power-up front during the opening flight: slabs below it are lit. */
  let wave = Infinity;

  function layout(dt: number, snap: boolean) {
    const k = snap ? 1 : 1 - Math.exp(-dt * 3.2);
    const kg = snap ? 1 : 1 - Math.exp(-dt * 12);
    for (let s = 0; s < N; s++) {
      if (!snap && delay[s] > 0) delay[s] -= dt;
      else {
        cur.ang[s] += (tgt.ang[s] - cur.ang[s]) * k;
        cur.y[s] += (tgt.y[s] - cur.y[s]) * k;
        cur.r[s] += (tgt.r[s] - cur.r[s]) * k;
        cur.dim[s] += (tgt.dim[s] - cur.dim[s]) * k;
      }
      cur.glow[s] += ((s === hovered ? 1 : 0) - cur.glow[s]) * kg;
      // Opening flight: dark until the front passes, with a brief flare as it does.
      const lit = clamp((wave - cur.y[s]) / 1.6, 0, 1);
      const g = Math.max(cur.glow[s], Math.exp(-(((wave - cur.y[s] - 0.7) / 1.1) ** 2)) * 0.9);
      const dim = cur.dim[s] * lit;
      const r = cur.r[s] + g * 0.42;
      tmpV.set(r * Math.sin(cur.ang[s]), cur.y[s], r * Math.cos(cur.ang[s]));
      tmpQ.setFromAxisAngle(yAxis, cur.ang[s]);
      slabMatrix[s].compose(tmpV, tmpQ, hidden[s] || lit <= 0 ? zero : lit < 1 ? grow.setScalar(0.35 + 0.65 * easeOut(lit)) : one);
      slabMatrix[s].toArray(matrices.array, s * 16);
      const real = slabItem[s] >= 0 ? 1 : 0;
      slabState.setXYZW(s, g, dim, real, 0);
      const t = (0.22 * lit + 0.78 * dim) * (real ? 1 : 0.7) * (1 + g * 0.4);
      tints.setXYZ(s, t, t, t);
    }
    matrices.needsUpdate = true;
    slabState.needsUpdate = true;
    tints.needsUpdate = true;
  }

  // ---- Camera rig ------------------------------------------------------------------------
  // h = position along the strand (slot units); twist = extra rotation (0 = strand 0 in front).
  // Rotation and height are coupled like a screw, so the slab at slot h always faces the camera.
  const rig = { h: 0, vh: 0, tw: 0, vtw: 0, th: 0, ttw: 0, mode: 'settle' as 'drag' | 'coast' | 'settle' | 'drift' };
  const parallax = { x: 0, y: 0, tx: 0, ty: 0 };
  let idle = 0;
  // Opening flight: u runs 0..1 over dur seconds; amp 1 is the full first visit, smaller is the short return.
  let flight: { u: number; dur: number; amp: number; frozen: boolean } | null = null;
  const portrait = () => camera.aspect < 0.8;
  const camDist = () => (portrait() ? 6.4 : 8.6);

  function placeCamera() {
    const y = elevation(rig.h);
    const D = RADIUS + camDist();
    const px = parallax.x * 0.5, py = -parallax.y * 0.3;
    let rot = -rig.h * DTHETA + rig.tw;
    if (flight) {
      // Rise from just above the mirror floor, climb past the target while the helix turns,
      // then sink onto the first item. The power-up front runs ahead of the camera to the top.
      const { u, amp } = flight;
      const e = ease(u), hump = Math.pow(Math.sin(PI * e), 1.3) * amp;
      rot += (1 - e) * 2.6 * amp;
      camera.position.set(lerp(-1.4 * amp, px, e), lerp(lerp(y - 0.75, 0.2, amp), y - 0.75 + py, e) + hump * 6, lerp(D * (1 + 0.35 * amp), D, e));
      camera.lookAt(0, lerp(lerp(y, 1.2, amp), y + 0.5, e) + hump * 8.5, 0);
      wave = lerp(-1, elevation(SLOTS - 1) + 4, Math.pow(clamp((u - 0.04) / 0.9, 0, 1), 1 + 0.9 * amp));
    } else {
      camera.position.set(px, y - 0.75 + py, D);
      camera.lookAt(0, y + 0.5, 0);
    }
    helixRoot.rotation.y = mirrorRoot.rotation.y = rot;
    camera.updateMatrixWorld();
  }

  function nearestTwist(tw: number, strand: number) {
    const base = -strand * PI;
    return base + Math.round((tw - base) / (2 * PI)) * 2 * PI;
  }

  function settleTo(h: number, tw: number) {
    rig.th = clamp(h, 0, SLOTS - 1);
    rig.ttw = tw;
    rig.mode = 'settle';
    idle = 0;
  }

  function settleNearest() {
    settleTo(Math.round(rig.h), Math.round(rig.tw / PI) * PI);
  }

  function rigStep(dt: number) {
    idle += dt;
    if (rig.mode === 'coast') {
      rig.h += rig.vh * dt;
      rig.tw += rig.vtw * dt;
      const f = Math.exp(-dt * 3.2);
      rig.vh *= f;
      rig.vtw *= f;
      if (rig.h < 0 || rig.h > SLOTS - 1) rig.vh *= Math.exp(-dt * 12);
      if (Math.abs(rig.vh) < 0.8 && Math.abs(rig.vtw) < 0.35) settleNearest();
    } else if (rig.mode === 'settle') {
      const K = 34, C = 2 * Math.sqrt(K) * 0.92;
      rig.vh += ((rig.th - rig.h) * K - rig.vh * C) * dt;
      rig.vtw += ((rig.ttw - rig.tw) * K - rig.vtw * C) * dt;
      rig.h += rig.vh * dt;
      rig.tw += rig.vtw * dt;
      if (idle > 9 && !open && !frozen) rig.mode = 'drift';
    } else if (rig.mode === 'drift') {
      rig.tw += dt * 0.05;
    }
    parallax.x += (parallax.tx - parallax.x) * Math.min(1, dt * 2.5);
    parallax.y += (parallax.ty - parallax.y) * Math.min(1, dt * 2.5);
    if (flight && !flight.frozen) {
      flight.u = Math.min(1, flight.u + dt / flight.dur);
      if (flight.u >= 1) {
        flight = null;
        wave = Infinity;
        o.onIntroEnd?.();
      }
    }
  }

  /** Front strand and slot nearest the current rig position. */
  const frontStrand = () => (((Math.round(-rig.tw / PI) % 2) + 2) % 2);
  const frontSlab = () => frontStrand() * SLOTS + clamp(Math.round(rig.h), 0, SLOTS - 1);

  // ---- Filter re-layout -------------------------------------------------------------------
  /** Where each slab currently "lives" (slot k, strand) for focusing. */
  const placeOf = new Map<number, { k: number; strand: number }>();

  function applyFilter(ids: Set<string> | null, instant: boolean) {
    placeOf.clear();
    if (!ids) {
      matched = null;
      for (let s = 0; s < N; s++) {
        tgt.ang[s] = homeAngle(s) + Math.round((cur.ang[s] - homeAngle(s)) / (2 * PI)) * 2 * PI;
        tgt.y[s] = elevation(slotOf(s));
        tgt.r[s] = RADIUS;
        tgt.dim[s] = 1;
        delay[s] = Math.abs(slotOf(s) - rig.h) * 0.012;
      }
    } else {
      matched = new Set(items.map((it, i) => (ids.has(it.id) ? itemSlab[i] : -1)).filter((s) => s >= 0));
      const list = [...matched].sort((a, b) => slotOf(a) - slotOf(b) || a - b);
      const st = frontStrand();
      const k0 = clamp(Math.round(rig.h), Math.floor((list.length - 1) / 2), SLOTS - 1 - Math.ceil((list.length - 1) / 2));
      for (let s = 0; s < N; s++) {
        const j = list.indexOf(s);
        if (j >= 0) {
          const k = k0 + j - Math.floor((list.length - 1) / 2);
          const a = k * DTHETA + st * PI;
          tgt.ang[s] = a + Math.round((cur.ang[s] - a) / (2 * PI)) * 2 * PI;
          tgt.y[s] = elevation(k);
          tgt.r[s] = RADIUS + 0.8;
          tgt.dim[s] = 1;
          delay[s] = 0.28 + j * 0.09;
          placeOf.set(s, { k, strand: st });
        } else {
          tgt.ang[s] = homeAngle(s) + Math.round((cur.ang[s] - homeAngle(s)) / (2 * PI)) * 2 * PI;
          tgt.y[s] = elevation(slotOf(s)) - 1.9;
          tgt.r[s] = RADIUS - 1.7;
          tgt.dim[s] = 0.12;
          delay[s] = Math.abs(slotOf(s) - rig.h) * 0.01;
        }
      }
      if (list.length) settleTo(k0, nearestTwist(rig.tw, st));
    }
    if (instant || frozen) {
      delay.fill(0);
      layout(0, true);
      if (frozen) {
        rig.h = rig.th;
        rig.tw = rig.ttw;
      }
    }
  }

  // ---- Open / close: flight then decryption wipe -----------------------------------------
  let open: { item: number; slab: number; phase: 'fly' | 'wipe' | 'done' | 'back'; t: number; freeze?: number } | null = null;
  const from = { pos: new Vector3(), quat: new Quaternion(), scale: 1 };
  const dest = { pos: new Vector3(), quat: new Quaternion(), scale: 1 };
  const worldTmp = new Matrix4();
  const sTmp = new Vector3();

  function slabWorld(s: number) {
    helixRoot.updateMatrixWorld();
    worldTmp.multiplyMatrices(helixRoot.matrixWorld, slabMatrix[s]);
    worldTmp.decompose(from.pos, from.quat, sTmp);
    from.scale = 1;
  }

  function cardRect(): CardRect {
    const vw = renderer.domElement.clientWidth || innerWidth, vh = renderer.domElement.clientHeight || innerHeight;
    const aspect = SLAB_W / SLAB_H;
    if (vw < 700 && vh > vw) {
      const w = vw * 0.74;
      return { x: (vw - w) / 2, y: Math.max(96, vh * 0.4 - w / aspect - 30), w, h: w / aspect, sheet: true };
    }
    const w = Math.min(880, vw * 0.62, vh * 0.8 * aspect);
    const h = w / aspect;
    return { x: (vw - w) / 2 + (vw > 1100 ? 24 : 0), y: (vh - h) / 2, w, h, sheet: false };
  }

  function heroDest(rect: CardRect) {
    const vw = renderer.domElement.clientWidth || innerWidth, vh = renderer.domElement.clientHeight || innerHeight;
    const dist = 4.2;
    const perPx = (2 * dist * Math.tan((camera.fov * PI) / 360)) / vh;
    const fwd = camera.getWorldDirection(new Vector3());
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    dest.pos.copy(camera.position).addScaledVector(fwd, dist)
      .addScaledVector(right, (rect.x + rect.w / 2 - vw / 2) * perPx)
      .addScaledVector(up, -(rect.y + rect.h / 2 - vh / 2) * perPx);
    dest.quat.copy(camera.quaternion);
    dest.scale = (rect.h * perPx) / SLAB_H;
  }

  // Pointer tilt and glint while the card is open (x, y in -1..1 across the slab).
  const tilt = { x: 0, y: 0, tx: 0, ty: 0, g: 0, tg: 0 };
  const tiltQ = new Quaternion();
  const tiltV = new Vector3();
  function tiltStep(dt: number, rect: CardRect) {
    const k = 1 - Math.exp(-dt * 7);
    tilt.x += (tilt.tx - tilt.x) * k;
    tilt.y += (tilt.ty - tilt.y) * k;
    tilt.g += (tilt.tg - tilt.g) * k;
    const a = tilt.x * 0.09, b = tilt.y * 0.065;
    tiltQ.setFromAxisAngle(tiltV.set(1, 0, 0), b);
    hero.quaternion.multiply(tiltQ).multiply(tiltQ.setFromAxisAngle(yAxis, a));
    heroGlint.value.set(0.5 + 0.5 * tilt.x, 0.5 - 0.5 * tilt.y, tilt.g);
    const vh = renderer.domElement.clientHeight || innerHeight;
    o.onTilt?.(a, b, tilt.x, tilt.y, tilt.g, vh / (2 * Math.tan((camera.fov * PI) / 360)), rect.sheet);
  }

  const spinQ = new Quaternion();
  function placeHero(u: number) {
    const e = ease(u);
    hero.position.lerpVectors(from.pos, dest.pos, e);
    hero.position.y += Math.sin(PI * u) * 0.5;
    hero.quaternion.slerpQuaternions(from.quat, dest.quat, e);
    spinQ.setFromAxisAngle(yAxis, (1 - easeOut(u)) * 0.6 * Math.sin(PI * u));
    hero.quaternion.multiply(spinQ);
    hero.scale.setScalar(lerp(from.scale, dest.scale, e));
    heroEdgeWidth.value = 0.06 * hero.scale.x;
  }

  function openStep(dt: number) {
    if (!open) return;
    const it = items[open.item];
    const rect = cardRect();
    heroDest(rect);
    if (open.phase === 'fly') {
      open.t = Math.min(1, open.t + dt / 0.95);
      placeHero(open.t);
      U.uDim.value = lerp(1, 0.38, ease(open.t));
      if (open.t >= 1) {
        open.phase = 'wipe';
        open.t = open.freeze ?? 0;
        o.onOpenStart(it);
      }
    }
    if (open.phase === 'wipe' || open.phase === 'done') {
      placeHero(1);
      tiltStep(dt, rect);
      if (open.phase === 'wipe' && open.freeze === undefined) open.t = Math.min(1, open.t + dt / 1.3);
      heroWipe.value = open.t;
      heroKeep.value = rect.sheet ? 1 : 0;
      o.onWipe(it, open.t, rect);
      if (open.t >= 1) open.phase = 'done';
    }
    if (open.phase === 'back') {
      slabWorld(open.slab);
      open.t = Math.max(0, open.t - dt / 0.75);
      placeHero(open.t);
      tiltStep(dt, rect);
      heroWipe.value = 0;
      U.uDim.value = lerp(1, 0.38, ease(open.t));
      if (open.t <= 0) {
        hidden[open.slab] = 0;
        hero.visible = false;
        open = null;
        o.onClosed();
      }
    }
  }

  // ---- Hover tag (HTML, projected from the slab corner) -------------------------------------
  const tag = o.tag;
  function placeTag() {
    if (hovered < 0 || open) {
      tag.classList.remove('is-on');
      return;
    }
    helixRoot.updateMatrixWorld();
    tmpV.set(SLAB_W / 2, SLAB_H / 2, 0).applyMatrix4(slabMatrix[hovered]).applyMatrix4(helixRoot.matrixWorld).project(camera);
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    tag.style.transform = `translate3d(${((tmpV.x * 0.5 + 0.5) * w).toFixed(1)}px,${((-tmpV.y * 0.5 + 0.5) * h).toFixed(1)}px,0)`;
    tag.classList.add('is-on');
  }
  function fillTag(s: number) {
    const i = slabItem[s];
    const it = items[i];
    tag.classList.toggle('is-reserved', i < 0);
    tag.innerHTML = '<b></b><span></span><em></em>';
    tag.children[0].textContent = it ? it.code : `S${strandOf(s)}-${String(slotOf(s)).padStart(2, '0')}`;
    tag.children[1].textContent = it ? it.title : 'RESERVED · 预留档案位';
    tag.children[2].textContent = it ? '▸ 点击打开 · CLICK TO DECRYPT' : '尚无收录 · EMPTY SLOT';
  }

  // ---- Picking ----------------------------------------------------------------------------
  const ray = new Ray();
  const local = new Ray();
  const box = new Box3(new Vector3(-SLAB_W / 2, -SLAB_H / 2, -SLAB_T / 2 - 0.05), new Vector3(SLAB_W / 2, SLAB_H / 2, SLAB_T / 2 + 0.05));
  const inv = new Matrix4();
  const hit = new Vector3();
  function pick(x: number, y: number): number {
    const r = renderer.domElement.getBoundingClientRect();
    const nx = ((x - r.left) / r.width) * 2 - 1, ny = -((y - r.top) / r.height) * 2 + 1;
    ray.origin.copy(camera.position);
    ray.direction.set(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
    helixRoot.updateMatrixWorld();
    let best = -1, bestD = Infinity;
    for (let s = 0; s < N; s++) {
      if (hidden[s] || cur.dim[s] < 0.5) continue;
      worldTmp.multiplyMatrices(helixRoot.matrixWorld, slabMatrix[s]);
      inv.copy(worldTmp).invert();
      local.copy(ray).applyMatrix4(inv);
      if (local.intersectBox(box, hit)) {
        hit.applyMatrix4(worldTmp);
        const d = hit.distanceTo(camera.position);
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
    }
    return best;
  }

  function setHover(s: number) {
    if (s === hovered) return;
    hovered = s;
    if (s >= 0) fillTag(s);
    renderer.domElement.style.cursor = s >= 0 && slabItem[s] >= 0 ? 'pointer' : '';
    o.onHover(s >= 0 && slabItem[s] >= 0 ? items[slabItem[s]] : null);
  }

  // ---- Input ------------------------------------------------------------------------------
  const canvas = renderer.domElement;
  let drag: { x: number; y: number; h: number; tw: number; moved: boolean; lx: number; ly: number; lt: number } | null = null;
  const unitH = () => (portrait() ? 0.016 : 0.011);
  const unitT = () => (portrait() ? 0.009 : 0.005);
  let downAt = { x: 0, y: 0 };
  canvas.addEventListener('pointerdown', (e) => {
    api.skipIntro();
    downAt = { x: e.clientX, y: e.clientY };
    if (open) return;
    drag = { x: e.clientX, y: e.clientY, h: rig.h, tw: rig.tw, moved: false, lx: e.clientX, ly: e.clientY, lt: performance.now() };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      const r = canvas.getBoundingClientRect();
      parallax.tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      parallax.ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
    }
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 6) {
        drag.moved = true;
        rig.mode = 'drag';
        setHover(-1);
      }
      if (drag.moved) {
        const now = performance.now(), dt = Math.max(1, now - drag.lt) / 1000;
        rig.vh = ((e.clientY - drag.ly) * unitH()) / dt;
        rig.vtw = ((e.clientX - drag.lx) * unitT()) / dt;
        drag.lx = e.clientX;
        drag.ly = e.clientY;
        drag.lt = now;
        rig.h = clamp(drag.h + dy * unitH(), -0.5, SLOTS - 0.5);
        rig.tw = drag.tw + dx * unitT();
        idle = 0;
      }
      return;
    }
    if (!open && e.pointerType === 'mouse') setHover(pick(e.clientX, e.clientY));
  });
  canvas.addEventListener('pointerup', (e) => {
    const d = drag;
    drag = null;
    if (d?.moved) {
      rig.mode = 'coast';
      return;
    }
    if (open) {
      // A touch that slid across the slab was tilting it, not dismissing the card.
      if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 10) api.close();
      return;
    }
    const s = pick(e.clientX, e.clientY);
    if (s >= 0 && slabItem[s] >= 0) api.open(items[slabItem[s]].id);
    else if (s >= 0 && e.pointerType !== 'mouse') setHover(s);
  });
  window.addEventListener('pointermove', (e) => {
    if (!open || open.phase === 'fly' || open.phase === 'back') return;
    const r = cardRect(), c = canvas.getBoundingClientRect();
    tilt.tx = clamp((e.clientX - c.left - r.x - r.w / 2) / (r.w / 2), -1, 1);
    tilt.ty = clamp((e.clientY - c.top - r.y - r.h / 2) / (r.h / 2), -1, 1);
    tilt.tg = 1;
  });
  canvas.addEventListener('pointerleave', () => {
    parallax.tx = parallax.ty = 0;
    if (!drag) setHover(-1);
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      api.skipIntro();
      if (open) return;
      const d = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      if (rig.mode !== 'coast') {
        rig.mode = 'coast';
        rig.vh = 0;
        rig.vtw = 0;
      }
      rig.vh = clamp(rig.vh + d * 0.012, -14, 14);
      idle = 0;
      setHover(-1);
    },
    { passive: false },
  );

  // ---- Sizing, tier ---------------------------------------------------------------------
  function resize() {
    const w = o.host.clientWidth || innerWidth, h = o.host.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.8 ? 58 : 50;
    camera.updateProjectionMatrix();
    dustScale.value = (h * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * PI) / 360));
  }
  function applyTier(t: Tier) {
    tier = t;
    cfg = SETTINGS[t];
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.dpr));
    buildDust(cfg.dust);
    resize();
  }
  window.addEventListener('resize', () => {
    resize();
    if (frozen) api.render?.();
  });

  // ---- Loop -------------------------------------------------------------------------------
  let paused = false;
  let looping = false;
  let last = performance.now();
  let probe: number[] | null = o.autoTier ? [] : null;
  const pace = pacer(() => !!flight);

  function draw(dt: number) {
    U.uTime.value += dt;
    rigStep(dt);
    placeCamera();
    layout(dt, false);
    openStep(dt);
    placeTag();
    const t0 = performance.now();
    renderer.info.reset();
    renderer.render(scene, camera);
    o.onDepth(rig.h);
    o.onFrame?.(performance.now() - t0, renderer.info.render.calls);
  }

  function frame(now: number) {
    looping = !paused;
    if (!looping) return;
    requestAnimationFrame(frame);
    if (!pace(now)) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    draw(dt);
    if (probe && !flight && !pace.idle) {
      probe.push(dt);
      if (probe.length === 90) {
        const avg = probe.slice(10).reduce((s, x) => s + x, 0) / 80;
        probe = null;
        const next: Tier | null = avg > 0.034 ? 'low' : null;
        if (next && next !== tier) {
          applyTier(next);
          o.onTier(next);
        }
      }
    }
  }

  o.onProgress(0.9, 'COMPILING SHADERS');
  await nextFrame();
  applyTier(tier);
  const start = itemSlab[0] ?? 4;
  rig.h = rig.th = slotOf(start);
  rig.tw = rig.ttw = -strandOf(start) * PI;
  layout(0, true);
  placeCamera();
  renderer.compile(scene, camera);
  o.onProgress(1, 'READY');

  const indexOf = (id: string) => items.findIndex((it) => it.id === id);

  const api: Helix = {
    focus(id, instant = false) {
      const i = indexOf(id);
      if (i < 0) return;
      const s = itemSlab[i];
      const p = placeOf.get(s) ?? { k: slotOf(s), strand: strandOf(s) };
      settleTo(p.k, nearestTwist(rig.tw, p.strand));
      if (instant || frozen) {
        rig.h = rig.th;
        rig.tw = rig.ttw;
        rig.vh = rig.vtw = 0;
        placeCamera();
        layout(0, true);
      }
    },
    open(id, opts: OpenOptions = {}) {
      const i = indexOf(id);
      if (i < 0 || (open && open.phase !== 'done')) return;
      if (open) {
        hidden[open.slab] = 0;
        open = null;
      }
      const s = itemSlab[i];
      setHover(-1);
      if (rig.mode === 'drift' || rig.mode === 'coast') settleNearest();
      placeCamera();
      layout(0, false);
      slabWorld(s);
      hidden[s] = 1;
      heroCell.value = i;
      heroWipe.value = 0;
      hero.visible = true;
      open = { item: i, slab: s, phase: 'fly', t: 0, freeze: opts.freezeAt };
      o.onFly?.(items[i]);
      if (opts.freezeAt !== undefined || frozen) {
        open.t = 1;
        if (opts.tilt) [tilt.x, tilt.y, tilt.g] = [tilt.tx, tilt.ty, tilt.tg] = [...opts.tilt, 1];
        openStep(0);
        openStep(0);
      }
    },
    close() {
      if (!open || open.phase === 'back' || open.phase === 'fly') return;
      tilt.tx = tilt.ty = tilt.tg = 0;
      open.phase = 'back';
      open.t = 1;
      o.onClosed();
    },
    filter(ids, instant = false) {
      applyFilter(ids, instant);
    },
    step(d) {
      if (open) return;
      settleTo(Math.round(rig.mode === 'settle' ? rig.th : rig.h) + d, rig.mode === 'settle' ? rig.ttw : Math.round(rig.tw / PI) * PI);
    },
    turn(d) {
      if (open) return;
      settleTo(Math.round(rig.h), Math.round((rig.mode === 'settle' ? rig.ttw : rig.tw) / PI) * PI + d * PI);
    },
    hover(id) {
      if (id === null) return setHover(-1);
      const i = indexOf(id);
      if (i >= 0) setHover(itemSlab[i]);
      if (frozen) layout(0, true);
    },
    openFront() {
      const s = frontSlab();
      if (slabItem[s] >= 0) api.open(items[slabItem[s]].id);
    },
    screenCircle(id) {
      let i = id ? indexOf(id) : -1;
      if (!id) {
        const front = frontStrand();
        let best = Infinity;
        items.forEach((_, j) => {
          const d = Math.abs(slotOf(itemSlab[j]) - rig.h) + (strandOf(itemSlab[j]) === front ? 0 : 100);
          if (d < best) [best, i] = [d, j];
        });
      }
      if (i < 0) return null;
      helixRoot.updateMatrixWorld();
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const at = (x: number) => tmpV.set(x, 0, 0).applyMatrix4(slabMatrix[itemSlab[i]]).applyMatrix4(helixRoot.matrixWorld).project(camera);
      const c = at(0);
      const cx = (c.x * 0.5 + 0.5) * w, cy = (-c.y * 0.5 + 0.5) * h;
      const e = at(SLAB_W / 2);
      return { x: cx, y: cy, r: Math.hypot((e.x * 0.5 + 0.5) * w - cx, (-e.y * 0.5 + 0.5) * h - cy) * 1.05 };
    },
    isOpen: () => !!open,
    setTier(t) {
      probe = null;
      applyTier(t);
      if (frozen) api.render?.();
    },
    pause(p) {
      if (frozen) return;
      const was = paused;
      paused = p;
      if (was && !p && !looping) {
        last = performance.now();
        requestAnimationFrame(frame);
      }
    },
    render() {
      draw(0);
    },
    intro(opts: IntroOptions = {}) {
      const short = !!opts.short;
      flight = { u: opts.freezeAt ?? 0, dur: short ? 1.5 : 3.2, amp: short ? 0.3 : 1, frozen: opts.freezeAt !== undefined };
      placeCamera();
      layout(0, true);
    },
    skipIntro() {
      // Hurry the remaining flight through in about a third of a second.
      if (flight && !flight.frozen) flight.dur = Math.min(flight.dur, 0.35 / Math.max(0.01, 1 - flight.u));
    },
  };

  if (!frozen) {
    looping = true;
    requestAnimationFrame(frame);
  }
  return api;
}
