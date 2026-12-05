// The holographic network: glowing tube lines floating over a gridded floor, capsule and ring
// stations, linked-ring interchanges, outside-line portals and light capsules running the lines.

import {
  AdditiveBlending,
  BufferAttribute,
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  Curve,
  DoubleSide,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Scene,
  ShaderMaterial,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { RoutesData } from './data.ts';
import { HUB, type Layout, type LayoutLine, pointAt } from './layout.ts';
import type { Tier } from '../types.ts';

/** World units per grid unit, and the height the hologram floats at. */
export const S = 1.5;
export const H = 1.25;

export interface Pose {
  pos: Vector3;
  look: Vector3;
}

export interface Inset {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const TIER_CFG: Record<Tier, { dpr: number; radial: number; caps: number; aa: boolean }> = {
  medium: { dpr: 1.5, radial: 8, caps: 0.8, aa: true },
  low: { dpr: 1, radial: 6, caps: 0.55, aa: false },
};

class PathCurve extends Curve<Vector3> {
  constructor(private l: LayoutLine) {
    super();
  }
  getPoint(t: number, out = new Vector3()) {
    const p = pointAt(this.l, t * this.l.len);
    return out.set(p.x * S, 0, p.y * S);
  }
}

const TUBE_VS = /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const TUBE_FS = /* glsl */ `
uniform vec3 uColor; uniform float uDraw, uDim, uTime, uLen, uHalo;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  if (vUv.x > uDraw) discard;
  float f = abs(dot(normalize(vN), normalize(vV)));
  float s = vUv.x * uLen;
  float pulse = pow(0.5 + 0.5 * sin(s * 0.8 - uTime * 2.4), 16.0);
  float head = uDraw < 0.999 ? smoothstep(0.6, 0.0, (uDraw - vUv.x) * uLen) : 0.0;
  if (uHalo > 0.5) {
    float a = pow(f, 2.2) * (0.26 + pulse * 0.25 + head * 0.8);
    gl_FragColor = vec4(uColor * a * uDim, 1.0);
  } else {
    vec3 c = mix(uColor, vec3(1.0), 0.25 + 0.45 * pow(f, 4.0) + head);
    gl_FragColor = vec4(c * (0.9 + pulse * 0.6) * uDim, 1.0);
  }
}`;

const FLOOR_FS = /* glsl */ `
uniform float uTime, uS; uniform vec2 uC; uniform float uR;
varying vec3 vW;
float grid(vec2 p, float w) {
  vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
  return 1.0 - min(min(g.x, g.y) / w, 1.0);
}
void main() {
  vec2 p = vW.xz;
  float major = grid(p / uS, 1.0);
  float minor = grid(p / (uS * 0.25), 0.8);
  float d = length(p - uC);
  float fade = exp(-d * d / (uR * uR * 1.6));
  float ring = smoothstep(0.35, 0.0, abs(d - mod(uTime * 2.2, uR * 2.6))) * 0.5;
  vec3 col = vec3(0.012, 0.022, 0.035);
  col += vec3(0.09, 0.32, 0.42) * (major * 0.55 + minor * 0.16) * fade;
  col += vec3(0.1, 0.55, 0.75) * ring * major * fade;
  gl_FragColor = vec4(col, 1.0);
}`;

export interface RoutesScene {
  canvas: HTMLCanvasElement;
  resize(w: number, h: number, inset: Inset): void;
  dispose(): void;
  setTier(t: Tier): void;
  /** Per-line focus: 1 = lifted, 0 = resting, -1 = dimmed. Eased by the caller. */
  setFocus(lift: number[], dim: number[]): void;
  /** 0..1 opening progress: lines draw outward from the hub, stations light as reached. */
  setOpening(u: number): void;
  setVisited(v: Set<string>): void;
  /** Advance the running capsules. */
  advance(dt: number): void;
  render(t: number, pose: Pose): void;
  /** Overview pose; with `focus`, framed on that line alone (phones with the board open). */
  mapPose(t: number, focus?: number | null): Pose;
  openingPose(t: number): Pose;
  ridePose(li: number, s: number): Pose;
  /** World position of a station (with its current lift), for HTML labels. */
  stationWorld(id: string, out: Vector3): Vector3;
  /** Platform gate at stop k of line li (null hides it); sweep 0..1 runs the arrival light. */
  setGate(li: number | null, k: number, sweep: number): void;
  /** World position at arc length s along a line (with its lift). */
  trackWorld(li: number, s: number, out: Vector3): Vector3;
  /** 0..1: how lit a station is in the opening (1 afterwards). */
  stationLit(id: string): number;
  project(v: Vector3): { x: number; y: number; z: number };
  drawCalls(): number;
}

export function createScene(data: RoutesData, layout: Layout, tier: Tier): RoutesScene {
  let cfg = TIER_CFG[tier];
  const renderer = new WebGLRenderer({ antialias: cfg.aa, powerPreference: 'high-performance' });
  renderer.setClearColor(0x020407);
  const canvas = renderer.domElement;
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.05, 400);
  let W = 1, Hh = 1, inset: Inset = { left: 0, right: 0, top: 0, bottom: 0 };

  const box = layout.box;
  const center = new Vector3(((box.x0 + box.x1) / 2) * S, H, ((box.y0 + box.y1) / 2) * S);
  const radius = Math.max(4, (Math.hypot(box.x1 - box.x0, box.y1 - box.y0) / 2) * S);

  // ---- Floor -------------------------------------------------------------------------
  const floorMat = new ShaderMaterial({
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: FLOOR_FS,
    uniforms: { uTime: { value: 0 }, uS: { value: S }, uC: { value: [center.x, center.z] }, uR: { value: radius * 1.4 } },
    extensions: { derivatives: true } as never,
  });
  const floor = new Mesh(new PlaneGeometry(400, 400), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(center.x, 0, center.z);
  scene.add(floor);

  // ---- Lines -------------------------------------------------------------------------
  const lineGroups: Group[] = [];
  const lineMats: ShaderMaterial[][] = [];
  const shadowMats: MeshBasicMaterial[] = [];
  const maxLen = Math.max(...layout.lines.map((l) => l.len));
  let geoms: TubeGeometry[] = [];
  function buildTubes() {
    geoms.forEach((g) => g.dispose());
    geoms = [];
    lineGroups.forEach((g) => g.clear());
    layout.lines.forEach((l, li) => {
      const g = lineGroups[li] ?? (lineGroups[li] = new Group());
      if (!g.parent) scene.add(g);
      const color = new Color(data.lines[li].color);
      const segs = Math.ceil(l.len * 14);
      const curve = new PathCurve(l);
      const core = new TubeGeometry(curve, segs, 0.075, cfg.radial, false);
      const halo = new TubeGeometry(curve, segs, 0.3, cfg.radial, false);
      geoms.push(core, halo);
      const mk = (haloOn: boolean) =>
        new ShaderMaterial({
          vertexShader: TUBE_VS,
          fragmentShader: TUBE_FS,
          uniforms: { uColor: { value: color }, uDraw: { value: 1 }, uDim: { value: 1 }, uTime: { value: 0 }, uLen: { value: l.len * S }, uHalo: { value: haloOn ? 1 : 0 } },
          transparent: haloOn,
          ...(haloOn ? { blending: AdditiveBlending } : {}),
          depthWrite: !haloOn,
        });
      const mats = lineMats[li] ?? (lineMats[li] = [mk(false), mk(true)]);
      const c = new Mesh(core, mats[0]);
      const h = new Mesh(halo, mats[1]);
      c.position.y = h.position.y = H;
      g.add(c, h);
      // The hologram's faint projection on the floor.
      const sm = shadowMats[li] ?? (shadowMats[li] = new MeshBasicMaterial({ color, transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false }));
      const shadow = new Mesh(core, sm);
      shadow.scale.y = 0.02;
      shadow.position.y = 0.01;
      scene.add(shadow);
      g.userData.shadow?.removeFromParent();
      g.userData.shadow = shadow;
    });
  }
  buildTubes();

  // ---- Stations ----------------------------------------------------------------------
  const stationById = new Map(data.stations.map((s) => [s.id, s]));
  const white = new MeshBasicMaterial({ color: 0xf2f8ff });
  const capsuleGeo = new CapsuleGeometry(0.15, 0.34, 3, 10);
  const ringGeo = new TorusGeometry(0.3, 0.06, 6, 28);
  const visitRingGeo = new RingGeometry(0.4, 0.47, 32);
  const portalGeo = new OctahedronGeometry(0.28, 0);
  const hexGeo = new RingGeometry(0.46, 0.53, 6);
  const nodeGroups = new Map<string, Group>();
  const nodeLines = new Map<string, number[]>();
  const nodeArc = new Map<string, number[]>(); // per serving line: arc length of the stop
  const visitMarks = new Map<string, Mesh>();
  const litById = new Map<string, number>();
  const pillarPos: number[] = [];
  const lineMatsBasic = data.lines.map((l) => new MeshBasicMaterial({ color: l.color }));
  const up = new Vector3(0, 1, 0);

  layout.nodes.forEach((nd, id) => {
    const g = new Group();
    g.position.set(nd.p[0] * S, H, nd.p[1] * S);
    scene.add(g);
    nodeGroups.set(id, g);
    nodeLines.set(id, nd.lines);
    pillarPos.push(nd.p[0] * S, 0, nd.p[1] * S, nd.p[0] * S, H, nd.p[1] * S);
    if (id === HUB) {
      const hex = new Mesh(new RingGeometry(0.5, 0.62, 6), white);
      hex.rotation.x = -Math.PI / 2;
      const hex2 = new Mesh(new RingGeometry(0.78, 0.82, 6), new MeshBasicMaterial({ color: 0x7fdcff, transparent: true, opacity: 0.6, side: DoubleSide }));
      hex2.rotation.x = -Math.PI / 2;
      hex2.rotation.z = Math.PI / 6;
      g.add(hex, hex2);
      g.userData.spin = hex2;
      return;
    }
    const st = stationById.get(id)!;
    const arcs = nd.lines.map((li) => layout.lines[li].stopS[data.lines[li].stops.findIndex((s) => s.id === id) + 1]);
    nodeArc.set(id, arcs);
    // Ring / capsule positions: where each serving line actually passes (parallel tracks differ).
    const local = nd.lines.map((li, k) => {
      const p = pointAt(layout.lines[li], arcs[k]);
      return { x: (p.x - nd.p[0]) * S, z: (p.y - nd.p[1]) * S, tx: p.tx, ty: p.ty, li };
    });
    if (st.outside) {
      const d = new Mesh(portalGeo, lineMatsBasic[nd.lines[0]]);
      d.scale.set(1, 1.5, 1);
      const hx = new Mesh(hexGeo, white);
      hx.rotation.x = -Math.PI / 2;
      g.add(d, hx);
      g.userData.spin = d;
    } else if (nd.lines.length > 1) {
      local.forEach((p) => {
        const r = new Mesh(ringGeo, lineMatsBasic[p.li]);
        r.rotation.x = -Math.PI / 2;
        r.position.set(p.x, 0, p.z);
        g.add(r);
      });
      // Link bar across the rings, or a cross-bar when the tracks coincide.
      const a = local[0], b = local[local.length - 1];
      let dx = b.x - a.x, dz = b.z - a.z;
      let len = Math.hypot(dx, dz);
      if (len < 0.1) [dx, dz, len] = [-a.ty, a.tx, 0.6];
      const bar = new Mesh(new CapsuleGeometry(0.055, len + 0.4, 2, 6), white);
      bar.quaternion.setFromUnitVectors(up, new Vector3(dx / len, 0, dz / len));
      bar.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
      g.add(bar);
    } else {
      const p = local[0];
      const c = new Mesh(capsuleGeo, white);
      c.quaternion.setFromUnitVectors(up, new Vector3(-p.ty, 0, p.tx));
      c.position.set(p.x, 0, p.z);
      g.add(c);
    }
    const vm = new Mesh(visitRingGeo, new MeshBasicMaterial({ color: 0x9dffb8, transparent: true, opacity: 0.9, side: DoubleSide, blending: AdditiveBlending, depthWrite: false }));
    vm.rotation.x = -Math.PI / 2;
    vm.scale.setScalar(nd.lines.length > 1 && !st.outside ? 1.7 : 1.15);
    vm.visible = false;
    g.add(vm);
    visitMarks.set(id, vm);
  });

  const pillarGeo = new BufferGeometry();
  pillarGeo.setAttribute('position', new BufferAttribute(new Float32Array(pillarPos), 3));
  const pillars = new LineSegments(pillarGeo, new LineBasicMaterial({ color: 0x2a6f88, transparent: true, opacity: 0.45, blending: AdditiveBlending, depthWrite: false }));
  scene.add(pillars);

  // ---- Running capsules --------------------------------------------------------------
  const capGeo = new CapsuleGeometry(0.065, 0.32, 2, 6);
  capGeo.rotateZ(Math.PI / 2); // along +x
  let caps: InstancedMesh | null = null;
  let capState: { li: number; s: number }[] = [];
  function buildCaps() {
    if (caps) {
      scene.remove(caps);
      caps.dispose();
    }
    capState = [];
    layout.lines.forEach((l, li) => {
      const n = Math.max(2, Math.round((l.len / 2.6) * cfg.caps));
      for (let k = 0; k < n; k++) capState.push({ li, s: (l.len * k) / n });
    });
    caps = new InstancedMesh(capGeo, new MeshBasicMaterial({ color: 0xffffff }), capState.length);
    const c = new Color();
    capState.forEach((cs, i) => caps!.setColorAt(i, c.set(data.lines[cs.li].color).lerp(new Color(1, 1, 1), 0.55)));
    caps.frustumCulled = false;
    scene.add(caps);
  }
  buildCaps();
  const m4 = new Matrix4(), q = new Quaternion(), v3 = new Vector3(), sc = new Vector3(), xAxis = new Vector3(1, 0, 0);
  const stopDist = (li: number, s: number) => {
    let d = Infinity;
    for (const st of layout.lines[li].stopS) d = Math.min(d, Math.abs(st - s));
    return d;
  };

  // ---- Platform gate (ride arrival) ---------------------------------------------------
  const GATE_W = 1.2, GATE_H = 0.85;
  const gate = new Group();
  const gateMat = new MeshBasicMaterial({ color: 0xffffff });
  const postGeo = new BoxGeometry(0.06, GATE_H, 0.06);
  const lintelGeo = new BoxGeometry(GATE_W + 0.06, 0.06, 0.06);
  const gl = new Mesh(postGeo, gateMat), gr = new Mesh(postGeo, gateMat), gt = new Mesh(lintelGeo, gateMat);
  gl.position.set(-GATE_W / 2, GATE_H / 2, 0);
  gr.position.set(GATE_W / 2, GATE_H / 2, 0);
  gt.position.set(0, GATE_H, 0);
  const sweepMat = new ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 uColor; uniform float uSweep; varying vec2 vUv;
      void main() {
        float band = exp(-pow((vUv.x - (uSweep * 1.4 - 0.2)) * 9.0, 2.0));
        float edge = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
        float base = 0.07 + 0.1 * smoothstep(0.6, 1.0, uSweep);
        gl_FragColor = vec4(uColor * (band * 1.3 + base) * edge, 1.0);
      }`,
    uniforms: { uColor: { value: new Color() }, uSweep: { value: 0 } },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  });
  const sweepPlane = new Mesh(new PlaneGeometry(GATE_W, GATE_H), sweepMat);
  sweepPlane.position.y = GATE_H / 2;
  gate.add(gl, gr, gt, sweepPlane);
  gate.visible = false;
  scene.add(gate);
  let gateAt: { li: number; k: number } | null = null;

  // ---- State -------------------------------------------------------------------------
  let lifts = layout.lines.map(() => 0);
  let opening = 1;
  const dims = layout.lines.map(() => 1);

  function nodeLift(id: string) {
    let m = 0;
    for (const li of nodeLines.get(id) ?? []) m = Math.max(m, lifts[li]);
    return m;
  }

  // Fit the network into the free area between the HUD panels: iterate distance and a pan of the
  // look-at point until the projected bounds are centred and fill it (minus room for labels).
  const camRight = new Vector3(), camUp = new Vector3();
  function fitPose(dir: Vector3, focus: number | null, pad: { x: number; y: number }) {
    const pts: Vector3[] = [];
    if (focus === null) {
      layout.nodes.forEach((nd) => pts.push(new Vector3(nd.p[0] * S, H, nd.p[1] * S), new Vector3(nd.p[0] * S, H + 0.75, nd.p[1] * S)));
      layout.lines.forEach((l) => l.corners.forEach(([x, z]) => pts.push(new Vector3(x * S, H, z * S))));
    } else layout.lines[focus].corners.forEach(([x, z]) => pts.push(new Vector3(x * S, H, z * S), new Vector3(x * S, H + 1.2, z * S)));
    const target = center.clone();
    if (focus !== null) {
      const c = layout.lines[focus].corners;
      const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
      target.set(((Math.min(...xs) + Math.max(...xs)) / 2) * S, H + 0.4, ((Math.min(...ys) + Math.max(...ys)) / 2) * S);
    }
    const fw = Math.max(80, W - inset.left - inset.right - pad.x * 2), fh = Math.max(80, Hh - inset.top - inset.bottom - pad.y * 2);
    const fcx = (inset.left + W - inset.right) / 2, fcy = (inset.top + Hh - inset.bottom) / 2;
    let d = radius * 3;
    const n = new Vector3();
    for (let it = 0; it < 14; it++) {
      camera.position.copy(target).addScaledVector(dir, d);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of pts) {
        n.copy(p).project(camera);
        const sx = (n.x * 0.5 + 0.5) * W, sy = (-n.y * 0.5 + 0.5) * Hh;
        x0 = Math.min(x0, sx);
        x1 = Math.max(x1, sx);
        y0 = Math.min(y0, sy);
        y1 = Math.max(y1, sy);
      }
      const wpp = (2 * d * Math.tan((camera.fov * Math.PI) / 360)) / Hh;
      camRight.setFromMatrixColumn(camera.matrixWorld, 0);
      camUp.setFromMatrixColumn(camera.matrixWorld, 1);
      target.addScaledVector(camRight, ((x0 + x1) / 2 - fcx) * wpp).addScaledVector(camUp, -((y0 + y1) / 2 - fcy) * wpp);
      d *= Math.max(0.5, Math.min(2, Math.max((x1 - x0) / fw, (y1 - y0) / fh)));
    }
    return { target, d };
  }

  const fitCache = new Map<string, { target: Vector3; d: number }>();
  function mapPose(t: number, focus: number | null = null): Pose {
    const ph = W < 760;
    const az = -0.22 + Math.sin(t * 0.05) * 0.06;
    const el = ph ? 1.22 : 1.02;
    const dir = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const key = `${W}x${Hh}:${inset.left},${inset.right},${inset.top},${inset.bottom}:${focus}`;
    let f = fitCache.get(key);
    if (!f) {
      const dir0 = new Vector3(Math.sin(-0.22) * Math.cos(el), Math.sin(el), Math.cos(-0.22) * Math.cos(el));
      f = fitPose(dir0, focus, ph ? { x: 34, y: 16 } : { x: 70, y: 30 });
      if (focus !== null) f.d = Math.max(f.d, 7);
      fitCache.set(key, f);
    }
    return { pos: f.target.clone().addScaledVector(dir, f.d), look: f.target.clone() };
  }

  function openingPose(t: number): Pose {
    const p = mapPose(t);
    const off = p.pos.clone().sub(p.look);
    off.applyAxisAngle(up, 0.5).multiplyScalar(1.5);
    off.y *= 1.25;
    return { pos: p.look.clone().add(off), look: p.look };
  }

  function linePoint(li: number, s: number, out: Vector3) {
    const l = layout.lines[li];
    const p = pointAt(l, s);
    const over = s < 0 ? s : s > l.len ? s - l.len : 0;
    return out.set((p.x + p.tx * over) * S, H + lifts[li], (p.y + p.ty * over) * S);
  }

  // Ride camera. The view looks along the line's own (smoothed) direction; each stop gets a yaw
  // offset that keeps other lines out of the centre of the frame, eased between stops.
  const ground = (li: number, s: number) => {
    const l = layout.lines[li];
    const p = pointAt(l, s);
    const over = s < 0 ? s : s > l.len ? s - l.len : 0;
    return [(p.x + p.tx * over) * S, (p.y + p.ty * over) * S] as [number, number];
  };
  const heading = (li: number, s: number) => {
    const a = ground(li, s - 1.3), b = ground(li, s + 0.35);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as [number, number];
  };
  const rideBack = () => (W < 760 ? 5.6 : 4.6);
  const yawCache = new Map<string, number>();
  function stopYaw(li: number, k: number) {
    const key = `${li}:${k}:${W < 760}`;
    const hit = yawCache.get(key);
    if (hit !== undefined) return hit;
    const s = layout.lines[li].stopS[k];
    const [px, pz] = ground(li, s);
    const h = heading(li, s);
    const others: [number, number][] = [];
    layout.lines.forEach((l, j) => {
      if (j === li) return;
      for (let u = 0; u <= l.len; u += 0.2) {
        const q = ground(j, u);
        if (Math.hypot(q[0] - px, q[1] - pz) > 0.7 * S) others.push(q);
      }
    });
    // The hub is busy with converging lines: keep it out of frame unless it is the stop itself.
    if (k > 0) for (let i = 0; i < 6; i++) others.push([0, 0]);
    let best = 0, bestCost = Infinity;
    for (let deg = -45; deg <= 45; deg += 7.5) {
      const a = (deg * Math.PI) / 180;
      const dx = h[0] * Math.cos(a) - h[1] * Math.sin(a), dz = h[0] * Math.sin(a) + h[1] * Math.cos(a);
      const cx = px - dx * rideBack() * S * 0.6, cz = pz - dz * rideBack() * S * 0.6;
      let cost = Math.abs(deg) * 0.02;
      for (const [qx, qz] of others) {
        const vx = qx - cx, vz = qz - cz;
        const along = vx * dx + vz * dz;
        if (along < 0.3) continue;
        const ang = Math.atan2(vx * dz - vz * dx, along);
        cost += Math.exp(-((ang / 0.32) ** 2)) / (1 + along * 0.25);
      }
      if (cost < bestCost) [best, bestCost] = [a, cost];
    }
    yawCache.set(key, best);
    return best;
  }

  function ridePose(li: number, s: number): Pose {
    // Phones: farther back and higher, so the station sits above the platform panel.
    const ph = W < 760;
    const st = layout.lines[li].stopS;
    let k = 0;
    while (k + 1 < st.length && st[k + 1] <= s) k++;
    const u = k + 1 < st.length ? Math.max(0, Math.min(1, (s - st[k]) / (st[k + 1] - st[k] || 1))) : 0;
    const e = u * u * (3 - 2 * u);
    const yaw = stopYaw(li, k) * (1 - e) + (k + 1 < st.length ? stopYaw(li, k + 1) : stopYaw(li, k)) * e;
    const h = heading(li, s);
    const dx = h[0] * Math.cos(yaw) - h[1] * Math.sin(yaw), dz = h[0] * Math.sin(yaw) + h[1] * Math.cos(yaw);
    const here = linePoint(li, s, new Vector3());
    const back = rideBack();
    const pos = new Vector3(here.x - dx * back, here.y + (ph ? 3.0 : 1.9), here.z - dz * back);
    const look = new Vector3(here.x + dx * (ph ? 0.6 : 0.5), here.y - (ph ? 0.2 : 0.3), here.z + dz * (ph ? 0.6 : 0.5));
    return { pos, look };
  }

  function resize(w: number, h: number, ins: Inset) {
    W = w;
    Hh = h;
    inset = ins;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.dpr));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Centre the projection on the free area between the HUD panels.
    const cx = (ins.left + (w - ins.right)) / 2, cy = (ins.top + (h - ins.bottom)) / 2;
    camera.setViewOffset(w, h, w / 2 - cx, h / 2 - cy, w, h);
    camera.updateProjectionMatrix();
    fitCache.clear();
    yawCache.clear();
  }

  function render(t: number, pose: Pose) {
    floorMat.uniforms.uTime.value = t;
    layout.lines.forEach((l, li) => {
      lineGroups[li].position.y = lifts[li];
      const drawS = opening * (maxLen + 1);
      for (const m of lineMats[li]) {
        m.uniforms.uTime.value = t;
        m.uniforms.uDraw.value = Math.min(1, drawS / l.len);
        m.uniforms.uDim.value = dims[li];
      }
      shadowMats[li].opacity = 0.16 * dims[li] * Math.min(1, opening * 1.5);
    });
    nodeGroups.forEach((g, id) => {
      g.position.y = H + (id === HUB ? 0 : nodeLift(id));
      let lit = 1;
      if (id !== HUB) {
        // Light when the drawing front reaches the station on any of its lines.
        const arcs = nodeArc.get(id)!;
        const drawS = opening * (maxLen + 1);
        lit = Math.max(...arcs.map((a) => Math.min(1, Math.max(0, (drawS - a) / 0.8))));
        litById.set(id, lit);
        const dim = Math.max(...nodeLines.get(id)!.map((li) => dims[li]));
        g.scale.setScalar((lit < 1 ? lit * (1 + 0.5 * Math.sin(lit * Math.PI)) : 1) * (0.55 + 0.45 * Math.min(1, dim * 1.3)) + 1e-3);
      } else {
        g.scale.setScalar(Math.min(1, opening * 6) + 1e-3);
      }
      const spin = g.userData.spin as Mesh | undefined;
      if (spin) spin.rotation.y = t * 0.8;
      const vm = visitMarks.get(id);
      if (vm?.visible) (vm.material as MeshBasicMaterial).opacity = 0.55 + 0.35 * Math.sin(t * 3);
    });
    if (caps) {
      capState.forEach((cs, i) => {
        const l = layout.lines[cs.li];
        linePoint(cs.li, cs.s, v3);
        const p = pointAt(l, cs.s);
        q.setFromUnitVectors(xAxis, sc.set(p.tx, 0, p.ty));
        const vis = Math.min(1, cs.s / 0.6, (l.len - cs.s) / 0.6) * (cs.s < opening * maxLen ? 1 : 0) * (dims[cs.li] > 0.5 ? 1 : 0.4);
        sc.setScalar(Math.max(0.001, vis));
        v3.y += 0.0;
        m4.compose(v3, q, sc);
        caps!.setMatrixAt(i, m4);
      });
      caps.instanceMatrix.needsUpdate = true;
    }
    if (gateAt) {
      const s0 = layout.lines[gateAt.li].stopS[gateAt.k + 1];
      linePoint(gateAt.li, s0, gate.position);
      gate.position.y -= 0.32;
      const p = pointAt(layout.lines[gateAt.li], s0);
      gate.rotation.set(0, Math.atan2(-p.ty, p.tx) + Math.PI / 2, 0);
    }
    camera.position.copy(pose.pos);
    camera.lookAt(pose.look);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
  }

  return {
    canvas,
    resize,
    dispose() {
      scene.traverse((o) => {
        const m = o as Mesh;
        m.geometry?.dispose();
        const mat = m.material as MeshBasicMaterial | MeshBasicMaterial[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
      });
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
    setTier(t) {
      cfg = TIER_CFG[t];
      buildTubes();
      buildCaps();
      resize(W, Hh, inset);
    },
    setFocus(l, d) {
      lifts = l;
      d.forEach((v, i) => (dims[i] = v));
    },
    setOpening(u) {
      opening = u;
    },
    setVisited(v) {
      visitMarks.forEach((m, id) => (m.visible = v.has(id)));
    },
    advance(dt) {
      for (const cs of capState) {
        const l = layout.lines[cs.li];
        const d = stopDist(cs.li, cs.s);
        const v = 1.9 * (0.18 + 0.82 * Math.min(1, d / 1.1));
        cs.s += v * dt;
        if (cs.s > l.len) cs.s -= l.len;
      }
    },
    render,
    mapPose,
    openingPose,
    ridePose,
    trackWorld: (li, s, out) => linePoint(li, s, out),
    setGate(li, k, sweep) {
      gate.visible = li !== null;
      gateAt = li === null ? null : { li, k };
      if (li === null) return;
      gateMat.color.set(data.lines[li].color).lerp(new Color(1, 1, 1), 0.3 * (1 - sweep));
      sweepMat.uniforms.uColor.value.set(data.lines[li].color);
      sweepMat.uniforms.uSweep.value = sweep;
      gate.scale.set(1, Math.min(1, 0.2 + sweep * 3), 1);
    },
    stationWorld(id, out) {
      const g = nodeGroups.get(id);
      return g ? out.copy(g.position) : out.set(0, 0, 0);
    },
    project(v) {
      const n = v.clone().project(camera);
      return { x: (n.x * 0.5 + 0.5) * W, y: (-n.y * 0.5 + 0.5) * Hh, z: n.z };
    },
    stationLit: (id) => (id === HUB ? Math.min(1, opening * 6) : litById.get(id) ?? 1),
    drawCalls: () => renderer.info.render.calls,
  };
}
