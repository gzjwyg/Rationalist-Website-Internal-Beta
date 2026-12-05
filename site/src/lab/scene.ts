// The 3D world, lazy-loaded once the void screen has painted.
// Particle matter (particles.ts) in front, territory below (terrain.ts), the map above
// (constellation.ts), HTML labels projected on top, and a post pass with the cursor lens.

import { Color, Matrix4, PerspectiveCamera, Scene, Vector2, Vector3, WebGLRenderer } from 'three';
import { createTerrain } from './terrain.ts';
import { createConstellation, createDust, createRings, MAP_Y } from './constellation.ts';
import type { NodeState } from './constellation.ts';
import { createParticles } from './particles.ts';
import type { Particles, ShapeName } from './particles.ts';
import { EMBLEM, constellation, emblem, nearestMask, nebula, textPoints } from './shapes.ts';
import { createPost } from './post.ts';
import { createStreaks } from './streaks.ts';
import { TIER_SETTINGS } from './tier.ts';
import type { LabData, Tier, View } from './types.ts';
import { DOMAIN_LABEL } from './types.ts';
import { pacer } from './pace.ts';

export interface FrameStats {
  frame(now: number, calls: number, tier: Tier, particles: number): void;
}

export interface SceneOptions {
  host: HTMLElement;
  labels: HTMLElement;
  data: LabData;
  tier: Tier;
  /** Screenshot mode: no loop, render on demand only. */
  frozen: boolean;
  /** Let the frame-time probe lower the tier. */
  autoTier: boolean;
  /** Particle texture side override (particles = psize²). */
  psize: number | null;
  /** Force the lens pass on whatever the tier (screenshots). */
  forceLens: boolean;
  stats: FrameStats | null;
  onProgress(p: number, stage: string): void;
  onHover(index: number | null): void;
  onSelect(index: number | null): void;
  onCamera(x: number, z: number, yaw: number, pitch: number): void;
  onTier(t: Tier): void;
  /** 0..1 audio level (or a synthetic pulse when silent). */
  pulse(t: number): number;
  onPulse(v: number): void;
  /** HUD elements labels must keep clear of. */
  avoid?(): Element[];
  /** SVG overlay for the authorisation rings (drawn from the same clock as the 3D rings). */
  ringsSvg?: SVGSVGElement | null;
}

export type Stage = 'void' | 'calib' | 'auth' | 'scene';

export interface Scene3D extends View {
  /** False when float render targets were unavailable and the v1 scene runs without particles. */
  hasParticles: boolean;
  particleCount: number;
  stage(s: Stage): void;
  /** Emblem reaction to the calibration answer. */
  react(kind: 'good' | 'wrong' | 'meh'): void;
  morph(shape: ShapeName, seconds: number): void;
  shock(amp?: number): void;
  flash(): void;
  /** Camera dives from the overhead stage to the settled view; the map and terrain fade in. */
  dive(seconds: number): void;
  /** Screenshots: advance the simulation synchronously. */
  settle(seconds: number): void;
  /** Screenshots: put the lens at a screen point with a given strength. */
  lensAt(x: number, y: number, k: number): void;
  /** Screenshots: restart the terrain ripple as if it began `age` seconds ago. */
  ripple(age: number): void;
  select(id: string, instant?: boolean): void;
  render(): void;
  setHint(cb: () => void): void;
  /** Screen position (CSS px) of a node, or null when it is behind the camera. */
  screenOf(id: string): [number, number] | null;
  /** Warp jump: the camera accelerates through the map while the particles stretch into streaks. */
  warp(seconds: number): void;
  /** Screenshots: hold the warp at progress u (0..1). */
  warpAt(u: number): void;
  /** Back from the warp (page restored from the back/forward cache). */
  unwarp(): void;
}

interface Rig {
  target: Vector3;
  yaw: number;
  pitch: number;
  dist: number;
}

const FOV = 50;
const TAN = Math.tan((FOV * Math.PI) / 360);
const SETTLED_PITCH = 0.3;
const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const approach = (v: number, to: number, rate: number, dt: number) => v + (to - v) * Math.min(1, dt * rate);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

export async function createScene(o: SceneOptions): Promise<Scene3D> {
  const { data, host } = o;
  const frozen = o.frozen;
  let tier = o.tier;
  let cfg = TIER_SETTINGS[tier];
  // While loading, real progress drives the emblem condensing out of the dark.
  let loadMix = 0;
  let loading = true;
  const progress = (p: number, stage: string) => {
    loadMix = clamp((p - 0.62) / 0.38, 0, 1);
    o.onProgress(p, stage);
  };

  progress(0.6, 'WEBGL2 CONTEXT');
  await nextFrame();
  const renderer = new WebGLRenderer({ antialias: tier !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: frozen });
  renderer.setClearColor(new Color('#030405'), 1);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.dpr));
  renderer.info.autoReset = false;
  renderer.domElement.className = 'lab-canvas';
  host.prepend(renderer.domElement);
  const gl = renderer.getContext();
  progress(0.62, `RENDERER · ${String(gl.getParameter(gl.MAX_TEXTURE_SIZE))} MAX TEX`);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.5, 900);

  // ---- Camera rig (needed early: local shapes are placed in front of the camera) ----------
  // Portrait screens look down more steeply so the map fills the height instead of a thin band.
  const portraitK = () => clamp((1.1 - camera.aspect) / 0.6, 0, 1);
  const settledDist = () => 84 * clamp(1.25 / camera.aspect, 1, 1.75 + 1.15 * portraitK());
  const settled = (): Rig => ({ target: new Vector3(0, MAP_Y - 6, 0), yaw: 0, pitch: lerp(SETTLED_PITCH, 0.9, portraitK()), dist: settledDist() });
  const start = (): Rig => ({ target: new Vector3(0, MAP_Y, 0), yaw: -0.9, pitch: 1.38, dist: 240 });
  let rig: Rig = start();
  let from: Rig = rig;
  let to: Rig = rig;
  let animT = 1;
  let animDur = 1;
  let diveU = 1;
  let revealK = 0;
  let revealTo = 0;
  const drift = { x: 0, y: 0, tx: 0, ty: 0, yaw: 0, pitch: 0 };

  function cameraFrom(r: Rig, extraYaw = 0, extraPitch = 0) {
    const yaw = r.yaw + extraYaw, pitch = clamp(r.pitch + extraPitch, -0.4, 1.5);
    camera.position.set(
      r.target.x + r.dist * Math.cos(pitch) * Math.sin(yaw),
      r.target.y + r.dist * Math.sin(pitch),
      r.target.z + r.dist * Math.cos(pitch) * Math.cos(yaw),
    );
    camera.lookAt(r.target);
    camera.updateMatrixWorld();
  }
  function blendRig(a: Rig, b: Rig, u: number, dip = 0): Rig {
    return {
      target: a.target.clone().lerp(b.target, u),
      yaw: lerp(a.yaw, b.yaw, u),
      pitch: lerp(a.pitch, b.pitch, u) - dip * Math.sin(Math.PI * clamp((u - 0.35) / 0.65, 0, 1)),
      dist: lerp(a.dist, b.dist, u),
    };
  }

  // ---- Pointer state (gravity well and lens) -------------------------------------------
  const pointer = { x: 0.5, y: 0.5, on: false, speed: 0, lastX: 0, lastY: 0, lastT: 0 };
  const lens = new Vector3(0.5, 0.5, 0);
  let lensTo = 0;
  let lensPinned = false;
  let tapUntil = -1;
  const ndc = new Vector3();
  const fwd = new Vector3();
  const well = new Vector3();

  // ---- Particle matter ----------------------------------------------------------------
  let P: Particles | null = null;
  const shapes = {} as Record<ShapeName, Float32Array>;
  let slotA: ShapeName = 'nebula';
  let slotB: ShapeName = 'emblem';
  let mix = 0;
  let morphT = 1;
  let morphDur = 1.6;
  let focus = 0;
  let focusTo = 0;
  let glyph = { aspect: 0.5, mobile: false };
  let bright = 0;
  let brightTo = 0;
  let boost = 0;
  let snap = 0;
  const shock = { t0: -100, amp: 0, centre: new Vector3() };
  const sq = { off: new Vector2(...EMBLEM.square), offTo: new Vector2(...EMBLEM.square), rot: 0, rotTo: 0, scale: 1, scaleTo: 1 };
  const emOff = { x: 0, y: 0, tx: 0, ty: 0, s: 1, ts: 1 };
  const timers: { at: number; fn: () => void }[] = [];
  const later = (s: number, fn: () => void) => timers.push({ at: t + s, fn });
  const hover = { pos: new Vector3(), k: 0, to: 0 };

  const halfH = (d: number) => d * TAN;
  const halfW = (d: number) => d * TAN * camera.aspect;
  const tmpM = new Matrix4();
  const tmpS = new Matrix4();
  function localMatrix(out: Matrix4, d: number, ox: number, oy: number, s: number) {
    return out
      .copy(camera.matrixWorld)
      .multiply(tmpM.makeTranslation(ox * halfW(d), oy * halfH(d), -d))
      .multiply(tmpS.makeScale(s, s, s));
  }
  function placeShape(name: ShapeName, out: Matrix4) {
    if (name === 'const' || name === 'blank') return out.identity();
    if (name === 'nebula') return localMatrix(out, 80, 0, 0, halfW(80) * 0.75);
    if (name === 'word') return localMatrix(out, 60, 0, 0.06, halfW(60) * 0.6);
    const s = 0.62 * emOff.s * Math.min(halfH(60), halfW(60) * 0.85);
    return localMatrix(out, 60, emOff.x, emOff.y, s);
  }
  const glyphScale = (d: number, portrait: boolean) =>
    Math.min(halfW(d) * (portrait ? 0.82 : 0.5), (halfH(d) * (portrait ? 0.34 : 0.4)) / Math.max(0.2, glyph.aspect));
  function placeGlyph(out: Matrix4) {
    const d = 30;
    const portrait = camera.aspect < 0.9;
    return localMatrix(out, d, portrait ? 0 : -0.2, portrait ? 0.5 : 0.36, glyphScale(d, portrait));
  }

  function particleBudget(n: number) {
    // Additive points: keep total light roughly constant across counts.
    return clamp(0.55 * Math.sqrt(32768 / n), 0.16, 1.1);
  }
  let brightScale = 1;

  /** Builds the GPGPU system at a texture side; resolves false if float targets are unsupported. */
  async function buildParticles(size: number, progressive: boolean): Promise<boolean> {
    const p = createParticles(renderer, size);
    if (!p) return false;
    const n = p.count;
    const step = async (k: number, label: string) => {
      if (progressive) {
        progress(k, label);
        await nextFrame();
      }
    };
    shapes.nebula = nebula(n);
    shapes.emblem = emblem(n);
    shapes.blank = new Float32Array(n * 4);
    await step(0.7, `TARGET · EMBLEM · ${n.toLocaleString('en')} PTS`);
    shapes.word = textPoints('理性文库', n).pos;
    await step(0.76, 'TARGET · WORDMARK 理性文库 · RASTERISED');
    shapes.const = constellation(n, data, MAP_Y, true).pos;
    await step(0.8, `TARGET · CONSTELLATION · ${data.links.length / 3} LINKS`);
    if (P) {
      scene.remove(P.points);
      P.points.geometry.dispose();
    }
    P = p;
    scene.add(p.points);
    p.setTarget('A', shapes[slotA]);
    p.setTarget('B', shapes[slotB]);
    // Start scattered far out in the dark (first build) or on the current destination (rebuild).
    const init = new Float32Array(n * 4);
    const m = placeShape(slotB, new Matrix4());
    const v = new Vector3();
    const centre = new Vector3().applyMatrix4(placeShape('nebula', new Matrix4()));
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      if (progressive) {
        const a = rnd() * Math.PI * 2, b = Math.acos(2 * rnd() - 1), r = 50 + rnd() * 150;
        v.set(Math.sin(b) * Math.cos(a) * r, Math.cos(b) * r, Math.sin(b) * Math.sin(a) * r).add(centre);
      } else v.set(shapes[slotB][i * 4], shapes[slotB][i * 4 + 1], shapes[slotB][i * 4 + 2]).applyMatrix4(m);
      init.set([v.x, v.y, v.z, 0], i * 4);
    }
    p.reset(init);
    p.render.uniforms.uScale.value = pixelScale;
    brightScale = particleBudget(n);
    return true;
  }

  progress(0.64, 'GPGPU · ALLOCATING FLOAT TARGETS');
  await nextFrame();
  let pixelScale = 1;
  resizeCamera();
  cameraFrom(rig);
  const size = o.psize ?? cfg.psize;
  const ok = await buildParticles(size, true);
  if (ok) progress(0.82, `GPGPU · ${size}² = ${(size * size).toLocaleString('en')} PARTICLES · ${P!.precision.toUpperCase()}32`.replace('HALF32', 'HALF16'));
  else progress(0.82, 'GPGPU UNAVAILABLE · FALLBACK SCENE');
  // A particle-only loop runs while the rest loads, so the emblem condenses with real progress.
  let t = 0;
  let lastPulse = 0;
  const matA = new Matrix4(), matB = new Matrix4(), matG = new Matrix4();
  if (!frozen) {
    let prev = performance.now();
    const loadFrame = (now: number) => {
      if (!loading) return;
      requestAnimationFrame(loadFrame);
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      t += dt;
      stepParticles(dt);
      cameraFrom(rig);
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      o.onPulse(lastPulse);
    };
    requestAnimationFrame(loadFrame);
  }

  // ---- Territory and map ----------------------------------------------------------------
  await nextFrame();
  const terrain = createTerrain(cfg.terrain);
  terrain.material.uniforms.uFade.value = 0;
  scene.add(terrain.mesh);
  const dust = createDust(1600);
  scene.add(dust.points);
  progress(0.86, `TERRITORY · ${cfg.terrain}² CONTOUR MESH`);

  await nextFrame();
  const map = createConstellation(data, 1);
  scene.add(map.group);
  const rings = createRings();
  scene.add(rings.group);
  map.group.visible = dust.points.visible = rings.group.visible = false;
  progress(0.9, `MAP · ${data.nodes.length} NODES`);

  let streaks: ReturnType<typeof createStreaks> | null = null;
  let warpU = 0;
  let warpDur = 1.2;
  let warping = false;
  const warpFwd = new Vector3();

  let post: ReturnType<typeof createPost> | null = null;

  // ---- Labels (HTML, projected) -------------------------------------------------------
  const labelEls = data.nodes.map((n, i) => {
    const el = document.createElement('div');
    el.className = 'lab-label' + (n.kind === 'name' ? ' is-name' : '');
    el.dataset.i = String(i);
    el.innerHTML = `<b></b><span></span><em></em>`;
    el.children[0].textContent = n.zh;
    el.children[1].textContent = n.en;
    el.children[2].textContent = n.note;
    o.labels.append(el);
    return el;
  });
  const domainEls: { el: HTMLElement; at: Vector3 }[] = [];
  for (const d of new Set(data.nodes.filter((n) => n.kind === 'term').map((n) => n.domain))) {
    const idx = data.nodes.map((n, i) => (n.kind === 'term' && n.domain === d ? i : -1)).filter((i) => i >= 0);
    if (idx.length < 3) continue;
    const at = idx.reduce((s, i) => s.add(map.at(i)), new Vector3()).divideScalar(idx.length);
    at.y = Math.max(...idx.map((i) => map.at(i).y)) + 7;
    const el = document.createElement('div');
    el.className = 'lab-domain';
    el.textContent = DOMAIN_LABEL[d] ?? d.toUpperCase();
    o.labels.append(el);
    domainEls.push({ el, at });
  }

  // ---- Selection state ------------------------------------------------------------------
  const neighbours = data.nodes.map(() => new Set<number>());
  for (let k = 0; k < data.links.length; k += 3) {
    neighbours[data.links[k]].add(data.links[k + 1]);
    neighbours[data.links[k + 1]].add(data.links[k]);
  }
  const index = new Map(data.nodes.map((n, i) => [n.id, i]));
  let hovered: number | null = null;
  let selected: number | null = null;
  let matches: Set<number> | null = null;
  let namesOn = cfg.names;
  map.showNames(namesOn);

  function repaint() {
    map.setState((i): NodeState => {
      if (i === selected) return 3;
      if (i === hovered) return 2;
      if (matches && !matches.has(i)) return 1;
      if (selected !== null && !matches && !neighbours[selected].has(i)) return 1;
      return 0;
    });
  }

  // ---- Rings: one clock (scene time t) drives the SVG authorisation rings and the 3D orbit rings.
  // The SVG rings are the 3D rings projected every frame, so when one fades into the other
  // during the dive they coincide exactly.
  const RING_END = [42, 58, 94];
  const RING_TILT = [0.16, -0.1, 0.06];
  let ringT0 = -1; // scene time the rings began to open (authorisation); -1: already open
  let svgRings = false;
  const ringGrow = (i: number) => (ringT0 < 0 ? 1 : 1 - Math.pow(1 - clamp((t - ringT0 - i * 0.22) / 1.6, 0, 1), 3));
  const SVGNS = 'http://www.w3.org/2000/svg';
  const svg = o.ringsSvg ?? null;
  const svgEls = svg
    ? RING_END.map((r, i) => {
        const mk = (tag: string, cls: string) => {
          const el = document.createElementNS(SVGNS, tag);
          el.setAttribute('class', cls);
          return svg.appendChild(el);
        };
        const ticks = mk('path', 'r-ticks');
        const ring = mk('path', 'r-ring' + (i === 1 ? ' is-main' : ''));
        const dot = mk('circle', 'r-dot');
        dot.setAttribute('r', '3');
        const label = mk('text', 'r-label');
        label.textContent = `R${r} · ${['MAP', 'MODEL', 'TERRITORY'][i]}`;
        return { ring, ticks, dot, label };
      })
    : [];
  const rv = new Vector3();
  const toScreen = (m: Matrix4, x: number, y: number, z: number, w: number, h: number) => {
    rv.set(x, y, z).applyMatrix4(m).project(camera);
    return rv.z > 1 ? null : [(rv.x * 0.5 + 0.5) * w, (-rv.y * 0.5 + 0.5) * h];
  };
  function placeRings() {
    rings.group.position.set(0, MAP_Y, 0);
    rings.group.rotation.set(-Math.PI / 2, 0, 0);
    rings.rings.forEach((h, i) => {
      h.scale.setScalar(RING_END[i] * Math.max(0.001, ringGrow(i)));
      h.rotation.set(RING_TILT[i], 0, t * 0.02 * (i % 2 ? -1 : 1));
    });
    rings.group.updateMatrixWorld(true);
    rings.setDots(t);
    rings.setOpacity(0.32 * revealK);
    if (!svg) return;
    const k = svgRings ? 1 - revealK : 0;
    svg.style.opacity = k.toFixed(3);
    if (k < 0.005) return;
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    rings.rings.forEach((holder, i) => {
      const m = holder.matrixWorld;
      const e = svgEls[i];
      let d = '';
      let pen = false;
      for (let s = 0; s <= 96; s++) {
        const a = (s / 96) * Math.PI * 2;
        const p = toScreen(m, Math.cos(a), Math.sin(a), 0, w, h);
        if (!p) {
          pen = false;
          continue;
        }
        d += `${pen ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
        pen = true;
      }
      e.ring.setAttribute('d', d);
      // Graduations: every 5° on the middle ring, every 30° on the others, pointing outwards.
      let td = '';
      const n = i === 1 ? 72 : 12;
      for (let s = 0; s < n; s++) {
        const a = (s / n) * Math.PI * 2;
        const len = s % (n / 4) === 0 ? 0.09 : i === 1 && s % 6 === 0 ? 0.05 : 0.025;
        const p = toScreen(m, Math.cos(a), Math.sin(a), 0, w, h);
        const q = toScreen(m, Math.cos(a) * (1 + len), Math.sin(a) * (1 + len), 0, w, h);
        if (p && q) td += `M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
      }
      e.ticks.setAttribute('d', td);
      const a = rings.dotAngle(i, t);
      const p = toScreen(m, Math.cos(a), Math.sin(a), 0, w, h);
      e.dot.style.opacity = e.label.style.opacity = p ? clamp(ringGrow(i) * 3 - 2, 0, 1).toFixed(2) : '0';
      if (p) {
        e.dot.setAttribute('cx', p[0].toFixed(1));
        e.dot.setAttribute('cy', p[1].toFixed(1));
        e.label.setAttribute('x', (p[0] + 9).toFixed(1));
        e.label.setAttribute('y', (p[1] - 7).toFixed(1));
      }
    });
  }

  // ---- Sizing -----------------------------------------------------------------------
  function resizeCamera() {
    const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    pixelScale = (h * renderer.getPixelRatio()) / (2 * TAN);
    if (P) P.render.uniforms.uScale.value = pixelScale;
  }
  function resize() {
    resizeCamera();
    const pr = renderer.getPixelRatio();
    map.setPixelScale(pixelScale);
    dust.setPixelScale(pixelScale);
    rings.setPixelScale(pixelScale);
    post?.setSize(renderer.domElement.width || innerWidth * pr, renderer.domElement.height || innerHeight * pr);
    if (animT >= 1 && diveU >= 1 && selected === null && revealTo > 0) rig = settled();
  }

  function applyTier(next: Tier, rebuild: boolean) {
    tier = next;
    cfg = TIER_SETTINGS[next];
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.dpr));
    const lens = cfg.lens || o.forceLens;
    if (lens !== !!post) {
      post?.dispose();
      post = lens ? createPost(renderer) : null;
    }
    namesOn = cfg.names || (selected !== null && data.nodes[selected].kind === 'name');
    map.showNames(namesOn);
    terrain.setSegments(cfg.terrain);
    dust.setCount(next === 'medium' ? 800 : 260);
    resize();
    if (rebuild && P && !o.psize && P.size !== cfg.psize) void buildParticles(cfg.psize, false);
  }
  applyTier(tier, false);

  // ---- Projection, labels, picking --------------------------------------------------
  const N = data.nodes.length;
  const sx = new Float32Array(N);
  const sy = new Float32Array(N);
  const sd = new Float32Array(N);
  const v = new Vector3();
  // Level of detail: each label has a wanted opacity, a shown opacity that eases towards it,
  // and a box offset from its node (one of the placement slots below, eased so it slides).
  const want = new Float32Array(N);
  const cur = new Float32Array(N);
  const ox = new Float32Array(N).fill(9);
  const oy = new Float32Array(N).fill(-8);
  const lead = new Float32Array(N);
  const slot = new Int8Array(N).fill(-1);
  const forced = new Uint8Array(N);
  const order = data.nodes.map((_, i) => i);
  const boxes: number[] = [];
  const bw = data.nodes.map((n) => n.zh.length * 13 + 4);
  const enW = data.nodes.map((n) => n.en.length * 7.2);
  const LINE = 16;
  let measured = false;
  let labelDt = 0;
  let avoidRects: DOMRect[] = [];
  let avoidAge = 99;
  const leaders = labelEls.map(() => {
    const l = document.createElement('i');
    l.className = 'lab-leader';
    o.labels.append(l);
    return l;
  });
  const domainW = domainEls.map((d) => d.el.textContent!.length * 10);
  const domainOp = domainEls.map(() => 0);

  /** Box offsets (top-left, relative to the node) for a w×h label: beside, above/below, then out on a leader. */
  function slotXY(k: number, w: number, h: number): [number, number] {
    const g = 9, L = 24;
    switch (k) {
      case 0: return [g, -h / 2];
      case 1: return [-g - w, -h / 2];
      case 2: return [-w / 2, -g - h];
      case 3: return [-w / 2, g];
      case 4: return [L, -L - h / 2];
      case 5: return [L, L - h / 2];
      case 6: return [-L - w, -L - h / 2];
      case 7: return [-L - w, L - h / 2];
      case 8: return [L * 1.8, -h / 2];
      default: return [-L * 1.8 - w, -h / 2];
    }
  }
  const SLOTS = 10;
  let hardN = 0;
  const hits = (x0: number, y0: number, x1: number, y1: number, hardOnly = false) => {
    for (let k = 0, n = hardOnly ? hardN : boxes.length; k < n; k += 4) if (x0 < boxes[k + 2] && x1 > boxes[k] && y0 < boxes[k + 3] && y1 > boxes[k + 1]) return true;
    return false;
  };

  function updateLabels() {
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    const dt = labelDt;
    labelDt = 0;
    if (!measured && revealK > 0.3) {
      measured = true;
      labelEls.forEach((el, i) => (bw[i] = Math.ceil((el.children[0] as HTMLElement).offsetWidth) + 2 || bw[i]));
      domainEls.forEach((d, i) => (domainW[i] = d.el.offsetWidth || domainW[i]));
    }
    // HUD and panel rectangles are obstacles too (refreshed a few times a second).
    avoidAge += dt;
    if (avoidAge > 0.4 || frozen) {
      avoidAge = 0;
      avoidRects = (o.avoid?.() ?? []).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0);
    }
    // How important a label must be to show: everything up close, only the key concepts from afar.
    const ref = settledDist();
    const zoomK = clamp((rig.dist - 34) / (ref - 34), 0, 1.3);
    const touch = !pointer.on && t < tapUntil;
    const px = pointer.x * w, py = pointer.y * h, reach = Math.min(w, h) * (touch ? 0.28 : 0.2);
    const near = (i: number) => selected !== null && neighbours[selected].has(i);
    for (let i = 0; i < N; i++) {
      const isName = data.nodes[i].kind === 'name';
      want[i] = 0;
      forced[i] = 0;
      sd[i] = -1;
      if ((isName && !namesOn) || revealK < 0.5) continue;
      v.copy(map.at(i));
      const depth = v.distanceTo(camera.position);
      v.project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) continue;
      sx[i] = (v.x * 0.5 + 0.5) * w;
      sy[i] = (-v.y * 0.5 + 0.5) * h;
      sd[i] = depth;
      let a = clamp((ref + 126 - depth) / 90, 0, 1) * 0.88;
      if (matches) {
        a = matches.has(i) ? 1 : 0;
        forced[i] = a ? 1 : 0;
      } else if (i === hovered || i === selected) {
        a = 1;
        forced[i] = 2;
      } else if (near(i)) {
        a = 0.95;
        forced[i] = 1;
      } else {
        let need = (0.6 + (depth - ref) / 150) * zoomK;
        if (pointer.on || touch) need -= 1.1 * clamp(1 - Math.hypot(sx[i] - px, sy[i] - py) / reach, 0, 1);
        if (isName) need = Math.max(need, 0.2);
        a *= clamp((data.nodes[i].imp - need) / 0.1 + 0.5, 0, 1);
        if (selected !== null) a *= 0.35;
      }
      want[i] = a * clamp((revealK - 0.5) * 2, 0, 1);
    }
    // Place in priority order: hovered/selected, linked or matched, then by importance.
    // A label already showing keeps its place unless something more important needs it.
    const rank = (i: number) => forced[i] * 10 + data.nodes[i].imp + (cur[i] > 0.4 ? 0.25 : 0);
    order.sort((a, b) => rank(b) - rank(a));
    boxes.length = 0;
    // Hard obstacles (even hovered and linked labels stay clear): the HUD and the focus glyph.
    for (const r of avoidRects) boxes.push(r.left - 6, r.top - 6, r.right + 6, r.bottom + 6);
    if (focus > 0.25 && P) {
      const portrait = camera.aspect < 0.9, d = 30;
      const sc = glyphScale(d, portrait);
      const hx = (sc / halfW(d)) * w * 0.5, hy = ((sc * glyph.aspect) / halfH(d)) * h * 0.5;
      const cx = w * 0.5 * (1 + (portrait ? 0 : -0.2)), cy = h * 0.5 * (1 - (portrait ? 0.5 : 0.36));
      boxes.push(cx - hx, cy - hy, cx + hx, cy + hy);
    }
    hardN = boxes.length;
    // Every visible node is a small obstacle, so labels never sit on top of another node.
    for (let i = 0; i < N; i++) if (sd[i] > 0 && sd[i] < ref + 120 && (data.nodes[i].kind === 'term' || namesOn)) boxes.push(sx[i] - 6, sy[i] - 6, sx[i] + 6, sy[i] + 6);
    for (let k = 0; k < domainEls.length; k++) {
      const d = domainEls[k];
      v.copy(d.at);
      const depth = v.distanceTo(camera.position);
      v.project(camera);
      const show = v.z < 1 && selected === null && !matches && revealK > 0.9;
      const x = (v.x * 0.5 + 0.5) * w;
      let y = (-v.y * 0.5 + 0.5) * h;
      let op = show ? clamp((ref + 146 - depth) / 120, 0, 0.9) : 0;
      const half = domainW[k] / 2;
      if (x - half < 4 || x + half > w - 4) op = 0;
      // Over the cluster's own nodes, the title lifts a little; if it still collides it fades.
      let lift = 0;
      while (op > 0 && hits(x - half, y - lift - 8, x + half, y - lift + 8) && lift < 40) lift += 10;
      if (lift >= 40) op = 0;
      y -= lift;
      if (op > 0) boxes.push(x - half - 4, y - 9, x + half + 4, y + 9);
      domainOp[k] += (op - domainOp[k]) * (frozen ? 1 : Math.min(1, dt * 4));
      d.el.style.opacity = domainOp[k].toFixed(3);
      d.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
    }
    const fade = frozen ? 1 : Math.min(1, dt * 5);
    const slide = frozen ? 1 : Math.min(1, dt * 9);
    for (const i of order) {
      const el = labelEls[i];
      let target = want[i];
      let s = -1;
      let bx = 0, by = 0, lw = 0, lh = 0;
      if (target > 0.02) {
        const hot = i === hovered;
        const tall = hot || i === selected || near(i);
        lw = hot ? 260 : Math.max(i === selected ? bw[i] * 1.25 : bw[i], tall ? enW[i] : 0);
        lh = hot ? 104 : i === selected ? 38 : tall ? 30 : LINE;
        // Try last frame's slot first so labels hold still, then the rest in order.
        const prev = slot[i];
        for (let n = -1; n < SLOTS; n++) {
          const k = n < 0 ? prev : n;
          if (k < 0 || (n >= 0 && k === prev)) continue;
          if (hot && k !== 0 && k !== 1) continue;
          const [dx, dy] = slotXY(k, lw, lh);
          const x0 = sx[i] + dx, y0 = sy[i] + dy;
          if (x0 < 4 || y0 < 4 || x0 + lw > w - 4 || y0 + lh > h - 4) continue;
          if (hits(x0, y0, x0 + lw, y0 + lh, !!forced[i])) continue;
          s = k;
          bx = dx;
          by = dy;
          break;
        }
        if (s < 0) target = 0;
      }
      if (s >= 0) {
        boxes.push(sx[i] + bx - 3, sy[i] + by - 2, sx[i] + bx + lw + 3, sy[i] + by + lh + 2);
        if (cur[i] < 0.03 || slot[i] < 0) {
          ox[i] = bx;
          oy[i] = by;
        }
        slot[i] = s;
      } else if (cur[i] < 0.03) slot[i] = -1;
      cur[i] += (target - cur[i]) * fade;
      if (cur[i] < 0.005) cur[i] = 0;
      if (s >= 0) {
        ox[i] += (bx - ox[i]) * slide;
        oy[i] += (by - oy[i]) * slide;
      }
      lead[i] += ((slot[i] >= 4 ? 1 : 0) - lead[i]) * slide;
      el.style.opacity = cur[i].toFixed(3);
      const lx = sx[i] + ox[i], ly = sy[i] + oy[i];
      if (cur[i] > 0) el.style.transform = `translate3d(${lx.toFixed(1)}px,${ly.toFixed(1)}px,0)`;
      el.classList.toggle('is-hot', i === hovered);
      el.classList.toggle('is-sel', i === selected);
      el.classList.toggle('is-near', near(i));
      el.classList.toggle('is-left', ox[i] < -lw * 0.5);
      // Leader: from just outside the node to the nearest edge of the label's first line.
      const L = leaders[i];
      const lo = cur[i] * lead[i];
      L.style.opacity = lo.toFixed(3);
      if (lo > 0.01) {
        const ex = clamp(sx[i], lx, lx + (lw || bw[i])), ey = ly + LINE / 2;
        const dx = ex - sx[i], dy = ey - sy[i];
        const len = Math.hypot(dx, dy);
        L.style.width = `${Math.max(0, len - 4).toFixed(1)}px`;
        L.style.transform = `translate3d(${(sx[i] + (dx / len) * 4).toFixed(1)}px,${(sy[i] + (dy / len) * 4).toFixed(1)}px,0) rotate(${Math.atan2(dy, dx).toFixed(3)}rad)`;
      }
    }
  }

  function pick(x: number, y: number, touch: boolean): number | null {
    let best: number | null = null;
    let bestD = touch ? 30 : 18;
    for (let i = 0; i < sd.length; i++) {
      if (sd[i] < 0) continue;
      const d = Math.hypot(sx[i] - x, sy[i] - y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  // ---- Pointer: gravity well and lens -----------------------------------------------------
  function pointerWorld(out: Vector3) {
    const d = revealTo > 0 ? rig.dist : 60;
    ndc.set(pointer.x * 2 - 1, -(pointer.y * 2 - 1), 0.5).unproject(camera).sub(camera.position).normalize();
    camera.getWorldDirection(fwd);
    return out.copy(camera.position).addScaledVector(ndc, d / Math.max(0.2, ndc.dot(fwd)));
  }
  function trackPointer(e: PointerEvent) {
    const w = innerWidth, h = innerHeight;
    const now = performance.now();
    const dt = Math.max(1, now - pointer.lastT) / 1000;
    const dist = Math.hypot(e.clientX - pointer.lastX, e.clientY - pointer.lastY) / h;
    pointer.speed = Math.max(pointer.speed * 0.6, dist / dt);
    pointer.lastX = e.clientX;
    pointer.lastY = e.clientY;
    pointer.lastT = now;
    pointer.x = e.clientX / w;
    pointer.y = e.clientY / h;
    pointer.on = e.pointerType === 'mouse' || e.buttons > 0;
  }
  window.addEventListener('pointermove', trackPointer, { passive: true });
  window.addEventListener('pointerdown', (e) => {
    trackPointer(e);
    pointer.on = true;
    if (e.pointerType !== 'mouse') {
      tapUntil = t + 4;
      // Touch: a short lens pulse at each tap point.
      lens.set(pointer.x, 1 - pointer.y, 1);
    }
  }, { passive: true });
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') pointer.on = false;
  }, { passive: true });
  document.addEventListener('pointerleave', () => (pointer.on = false));

  // ---- Input on the canvas ------------------------------------------------------------
  const canvas = renderer.domElement;
  let down: { x: number; y: number; yaw: number; pitch: number; moved: boolean } | null = null;
  let hintCb: (() => void) | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, yaw: drift.yaw, pitch: drift.pitch, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    if (e.pointerType === 'mouse') {
      drift.tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      drift.ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
    }
    if (down) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.hypot(dx, dy) > 6) down.moved = true;
      if (down.moved) {
        drift.yaw = clamp(down.yaw - dx * 0.004, -0.8, 0.8);
        drift.pitch = clamp(down.pitch + dy * 0.003, -0.25, 0.35);
        hintCb?.();
      }
      return;
    }
    const hit = pick(e.clientX - r.left, e.clientY - r.top, false);
    if (hit !== hovered) {
      hovered = hit;
      canvas.style.cursor = hit === null ? '' : 'pointer';
      if (hit !== null) hover.pos.copy(map.at(hit));
      hover.to = hit === null ? 0 : 1;
      repaint();
      if (frozen) api.render();
      o.onHover(hit);
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    const wasDrag = down?.moved;
    down = null;
    if (wasDrag || revealTo === 0) return;
    const r = canvas.getBoundingClientRect();
    const hit = pick(e.clientX - r.left, e.clientY - r.top, e.pointerType !== 'mouse');
    if (hit !== null) api.select(data.nodes[hit].id);
    else if (selected !== null) api.clearSelection();
  });
  canvas.addEventListener('pointerleave', () => {
    drift.tx = drift.ty = 0;
    if (hovered !== null) {
      hovered = null;
      hover.to = 0;
      repaint();
    }
  });
  window.addEventListener('deviceorientation', (e) => {
    if (e.gamma == null || e.beta == null) return;
    drift.tx = clamp(e.gamma / 30, -1, 1);
    drift.ty = clamp((e.beta - 50) / 30, -1, 1);
  });
  window.addEventListener('resize', () => {
    resize();
    if (frozen) api.render();
  });

  // ---- Simulation step and draw ---------------------------------------------------------
  function step(dt: number) {
    t += dt;
    labelDt += dt;
    for (let k = timers.length - 1; k >= 0; k--) if (timers[k].at <= t) timers.splice(k, 1)[0].fn();
    if (diveU < 1) {
      diveU = Math.min(1, diveU + dt / animDur);
      rig = blendRig(from, to, ease(diveU), 0.2);
    } else if (animT < 1) {
      animT = Math.min(1, animT + dt / animDur);
      rig = blendRig(from, to, ease(animT));
    }
    drift.x = approach(drift.x, drift.tx, 2, dt);
    drift.y = approach(drift.y, drift.ty, 2, dt);
    revealK = approach(revealK, revealTo, revealTo > revealK ? 0.9 : 3, dt);
    stepParticles(dt);
    pointer.speed *= Math.exp(-dt * 3);
    // Lens: strength follows pointer speed and eases back to a faint resting lens.
    if (!lensPinned) {
      const touchOnly = matchMedia('(pointer: coarse)').matches;
      lensTo = touchOnly ? 0 : clamp(0.14 + pointer.speed * 0.5, 0, 1);
      if (!touchOnly) lens.x = approach(lens.x, pointer.x, 14, dt), (lens.y = approach(lens.y, 1 - pointer.y, 14, dt));
      lens.z = approach(lens.z, lensTo, lensTo > lens.z ? 8 : 1.6, dt);
    }

    terrain.material.uniforms.uPulse.value = lastPulse;
    terrain.material.uniforms.uFade.value = revealK;
    if (warping) warpU = Math.min(1, warpU + dt / warpDur);
  }

  /** Particle-only step: also runs on its own while the rest of the scene is still loading. */
  function stepParticles(dt: number) {
    if (loading) mix = loadMix;
    else if (morphT < 1) {
      morphT = Math.min(1, morphT + dt / morphDur);
      mix = morphT;
    }
    if (loading) brightTo = loadMix * 0.9 + 0.1;
    focus = approach(focus, focusTo, 1.6, dt);
    bright = approach(bright, brightTo, 1.5, dt);
    boost = approach(boost, 0, 2.2, dt);
    snap = approach(snap, 0, 1.2, dt);
    hover.k = approach(hover.k, hover.to, 5, dt);
    sq.off.x = approach(sq.off.x, sq.offTo.x, 5, dt);
    sq.off.y = approach(sq.off.y, sq.offTo.y, 5, dt);
    sq.rot = approach(sq.rot, sq.rotTo, 4, dt);
    sq.scale = approach(sq.scale, sq.scaleTo, 5, dt);
    emOff.x = approach(emOff.x, emOff.tx, 2.2, dt);
    emOff.y = approach(emOff.y, emOff.ty, 2.2, dt);
    emOff.s = approach(emOff.s, emOff.ts, 2.2, dt);
    const pulse = o.pulse(t);
    lastPulse = pulse;
    if (!P) return;
    const su = P.sim.uniforms;
    su.uMix.value = mix;
    su.uFocus.value = focus;
    const shockAge = t - shock.t0;
    su.uShock.value.set(shock.centre.x, shock.centre.y, shock.centre.z, shockAge * 75);
    su.uShockAmp.value = shockAge < 3 ? shock.amp * Math.exp(-shockAge * 1.4) : 0;
    su.uSnap.value = snap;
    su.uSqOff.value.copy(sq.off);
    su.uSqRot.value = sq.rot;
    su.uSqScale.value = sq.scale;
    const inScene = revealTo > 0;
    // Screen-space shapes (emblem, wordmark) hold tight; the constellation breathes; the nebula drifts.
    const tight = slotB === 'emblem' || slotB === 'word';
    su.uSpring.value = slotB === 'nebula' ? 0.6 : tight ? 9 : 2.2;
    su.uCurl.value = slotB === 'nebula' ? 6 : tight ? 0.8 : 2.4;
    su.uDamp.value = tight ? 4.6 : 2.6;
    if (pointer.on && dt > 0) {
      pointerWorld(well);
      su.uWell.value.set(well.x, well.y, well.z, (inScene ? 30 : 70) * (0.5 + Math.min(2, pointer.speed)));
    } else su.uWell.value.w = 0;
    su.uHover.value.set(hover.pos.x, hover.pos.y, hover.pos.z, hover.k);
    P.render.uniforms.uPulse.value = pulse;
    P.render.uniforms.uBright.value = brightScale * bright * (1 + boost) * (1 - revealK * 0.25);
    placeShape(slotA, matA);
    placeShape(slotB, matB);
    placeGlyph(matG);
    // Substeps keep slow devices (and software GL) from running the simulation in slow motion.
    const n = Math.min(3, Math.max(1, Math.ceil(dt * 30 - 0.01)));
    for (let k = 0; k < n; k++) P.step(dt / n, t - (dt * (n - 1 - k)) / n, matA, matB, matG);
  }

  /** Camera for the warp: forward along the heading, levelling out, the lens widening. */
  function warpCamera(extraYaw: number, extraPitch: number) {
    const u = warpU;
    const k = u * u;
    const yaw = rig.yaw + extraYaw;
    const travel = 135 * u * u * u;
    const r: Rig = {
      target: rig.target.clone().add(new Vector3(-Math.sin(yaw) * travel, -travel * 0.04, -Math.cos(yaw) * travel)),
      yaw,
      pitch: lerp(rig.pitch + extraPitch, 0.05, ease(u)),
      dist: rig.dist,
    };
    cameraFrom(r);
    // A faint shudder as the jump peaks.
    camera.position.y += Math.sin(t * 71) * 0.18 * k;
    camera.position.x += Math.sin(t * 53 + 1.3) * 0.12 * k;
    camera.fov = FOV + 30 * k;
    camera.updateProjectionMatrix();
    camera.getWorldDirection(warpFwd);
    terrain.material.uniforms.uWarp.value = k;
    if (P && streaks) streaks.update(P.render.uniforms.tPos.value, warpFwd, Math.min(1, u * 1.6) * clamp(camera.aspect / 1.6, 0.35, 1), 3 + 80 * k);
    // The streaks carry the light; the points shrink back so nearby clusters do not white out.
    if (P) P.render.uniforms.uBright.value = brightScale * bright * (1 - revealK * 0.25) * (1 - 0.7 * k);
  }

  function draw() {
    const idle = Math.sin(t * 0.05) * 0.07 * revealK;
    const ey = idle + (drift.x * 0.06 + drift.yaw) * revealK, ep = (-drift.y * 0.03 + drift.pitch) * revealK;
    if (warping) warpCamera(ey, ep);
    else cameraFrom(rig, ey, ep);
    terrain.material.uniforms.uTime.value = t;
    map.group.visible = revealK > 0.02;
    dust.points.visible = revealK > 0.02;
    rings.group.visible = revealK > 0.02;
    map.tick(t);
    placeRings();
    if (post) post.render(scene, camera, t, lens);
    else {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    }
    updateLabels();
    o.onCamera(camera.position.x, camera.position.z, rig.yaw + drift.yaw, rig.pitch);
    o.onPulse(lastPulse);
  }

  // ---- Loop -------------------------------------------------------------------------
  let last = performance.now();
  let paused = false;
  let probe: number[] | null = o.autoTier ? [] : null;
  let lastFrame = 0;
  let looping = false;
  const pace = pacer();

  function frame(now: number) {
    looping = !paused;
    if (!looping) return;
    requestAnimationFrame(frame);
    if (cfg.fps && now - lastFrame < 1000 / cfg.fps - 2) return;
    if (!pace(now)) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    lastFrame = now;
    last = now;
    renderer.info.reset(); // draw calls include the simulation passes
    step(dt);
    draw();
    o.stats?.frame(now, renderer.info.render.calls, tier, P?.count ?? 0);
    // Frame-time probe (runs once, during the void stage): lower the tier if frames are slow.
    if (probe && !loading && !pace.idle) {
      probe.push(dt);
      if (probe.length === 100) {
        const sorted = probe.slice(10).sort((a, b) => a - b);
        const med = sorted[sorted.length >> 1];
        probe = null;
        const next: Tier | null = med > 0.034 ? 'low' : null;
        if (next && next !== tier) {
          applyTier(next, true);
          o.onTier(next);
        }
      }
    }
  }
  function startLoop() {
    if (frozen || looping) return;
    looping = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  progress(0.94, 'COMPILING SHADERS');
  await nextFrame();
  resize();
  cameraFrom(rig);
  const t0 = performance.now();
  renderer.compile(scene, camera);
  progress(1, `SHADERS COMPILED · ${Math.round(performance.now() - t0)}MS`);
  loading = false;
  morphT = 1;
  mix = 1;
  brightTo = 1;
  startLoop();

  const api: Scene3D = {
    hasParticles: !!P,
    get particleCount() {
      return P?.count ?? 0;
    },
    stage(s) {
      const portrait = camera.aspect < 0.9;
      if (s === 'calib') {
        emOff.tx = portrait ? 0 : -0.5;
        emOff.ty = portrait ? 0.6 : 0.02;
        emOff.ts = portrait ? 0.58 : 0.8;
      } else {
        emOff.tx = 0;
        emOff.ty = 0;
        emOff.ts = 1;
      }
      if (s === 'auth') {
        ringT0 = t;
        svgRings = true;
      }
      if (s === 'scene') {
        revealTo = 1;
        brightTo = 1;
        if (frozen) {
          revealK = 1;
          rig = settled();
          diveU = animT = 1;
        }
      }
    },
    react(kind) {
      const c = EMBLEM.circle;
      if (kind === 'good') {
        // Well calibrated: snap into perfect alignment; circle and square briefly coincide.
        snap = 1;
        sq.offTo.set(c[0], c[1]);
        sq.scaleTo = (EMBLEM.r / EMBLEM.half) * 0.98;
        sq.rotTo = 0;
        boost = 0.6;
        later(1.8, () => {
          sq.offTo.set(...EMBLEM.square);
          sq.scaleTo = 1;
        });
      } else if (kind === 'wrong') {
        // Confidently wrong: a shockwave scatters them and the map slips off the territory.
        api.shock(520);
        sq.offTo.set(0.42, -0.34);
        sq.rotTo = 0.24;
        sq.scaleTo = 0.92;
      } else {
        sq.offTo.set(EMBLEM.square[0] + 0.12, EMBLEM.square[1] - 0.08);
        sq.rotTo = 0.06;
      }
    },
    morph(shape, seconds) {
      if (!P) return;
      if (mix > 0.5) {
        slotA = slotB;
        P.setTarget('A', shapes[slotA]);
      }
      slotB = shape;
      P.setTarget('B', shapes[shape]);
      mix = 0;
      morphT = 0;
      morphDur = seconds;
    },
    shock(amp = 900) {
      shock.t0 = t;
      shock.amp = amp;
      shock.centre.set(0, 0, 0).applyMatrix4(placeShape(slotB === 'const' ? 'word' : slotB, matB));
    },
    flash() {
      boost = 1.5;
    },
    dive(seconds) {
      from = start();
      to = settled();
      rig = from;
      diveU = 0;
      animDur = seconds;
      revealTo = 1;
    },
    settle(seconds) {
      const n = Math.round(seconds * 60);
      for (let k = 0; k < n; k++) step(1 / 60);
      draw();
    },
    lensAt(x, y, k) {
      lensPinned = true;
      lens.set(x, 1 - y, k);
      if (!post) applyTier(tier, false);
    },
    ripple(age) {
      terrain.material.uniforms.uRipple.value.z = t - age;
    },
    select(id, instant = false) {
      const i = index.get(id);
      if (i === undefined) return;
      if (data.nodes[i].kind === 'name' && !namesOn) {
        namesOn = true;
        map.showNames(true);
      }
      selected = i;
      matches = null;
      repaint();
      // Keep the node clear of the panel: left of centre on wide screens, upper part on phones.
      const portrait = camera.aspect < 0.9;
      const dist = portrait ? 46 : 38;
      const yaw = rig.yaw + drift.yaw;
      drift.yaw = 0;
      const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const hh = dist * TAN;
      const target = map.at(i);
      if (portrait) target.y -= hh * 0.42;
      else target.addScaledVector(right, hh * camera.aspect * 0.24);
      const dest: Rig = { target, yaw, pitch: 0.24, dist };
      diveU = 1;
      revealTo = 1;
      if (instant || frozen) {
        rig = dest;
        animT = 1;
      } else {
        from = { ...rig, yaw };
        to = dest;
        animT = 0;
        animDur = 1.3;
      }
      // Focus glyphs: the ~30% of particles nearest the node write its term in front of the camera.
      const at = map.at(i);
      if (P) {
        const mask = nearestMask(shapes.const, P.count, at.x, at.y, at.z, 0.3);
        const g = textPoints(data.nodes[i].zh, P.count, mask, 9 + i);
        glyph = { aspect: g.aspect, mobile: portrait };
        P.setTarget('G', g.pos);
        focusTo = 1;
        if (focus > 0.5) focus = 0.35; // re-flow when hopping between nodes
      }
      // Ripple through the terrain from the node's ground position.
      terrain.material.uniforms.uRipple.value.set(at.x, at.z, t, 1);
      o.onSelect(i);
      if (frozen) api.render();
    },
    clearSelection() {
      if (selected === null) return;
      selected = null;
      focusTo = 0;
      repaint();
      from = { ...rig };
      to = settled();
      to.yaw = rig.yaw;
      animT = 0;
      animDur = 1.4;
      o.onSelect(null);
    },
    flyTo(id) {
      api.select(id);
    },
    filter(ids) {
      matches = ids ? new Set([...ids].map((id) => index.get(id)!).filter((i) => i !== undefined)) : null;
      repaint();
      if (frozen) api.render();
    },
    setTier(next) {
      probe = null;
      applyTier(next, true);
      if (frozen) api.render();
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
      draw();
    },
    setHint(cb) {
      hintCb = cb;
    },
    screenOf(id) {
      const i = data.nodes.findIndex((n) => n.id === id);
      if (i < 0) return null;
      const r = canvas.getBoundingClientRect();
      const v = new Vector3().copy(map.at(i)).project(camera);
      return v.z > 1 ? null : [r.left + (v.x * 0.5 + 0.5) * r.width, r.top + (-v.y * 0.5 + 0.5) * r.height];
    },
    warp(seconds) {
      if (P && (!streaks || streaks.size !== P.size)) {
        if (streaks) {
          scene.remove(streaks.lines);
          streaks.dispose();
        }
        streaks = createStreaks(P.size);
        scene.add(streaks.lines);
      }
      hover.to = 0;
      lensTo = 0;
      lensPinned = true;
      lens.z = 0;
      warpDur = seconds;
      warpU = 0;
      warping = true;
    },
    warpAt(u) {
      api.warp(1);
      warpU = u;
      draw();
    },
    unwarp() {
      warping = false;
      warpU = 0;
      lensPinned = false;
      camera.fov = FOV;
      camera.updateProjectionMatrix();
      terrain.material.uniforms.uWarp.value = 0;
      streaks?.update(P!.render.uniforms.tPos.value, warpFwd, 0, 0);
    },
  };
  return api;
}
