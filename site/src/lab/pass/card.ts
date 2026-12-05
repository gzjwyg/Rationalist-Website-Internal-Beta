// The WebGL pass: an extruded rounded card with a per-level material shader, spring-driven tilt and flip,
// a scan-in intro with converging particles, dust and a backdrop. One renderer, ~5 draw calls.

import * as THREE from 'three';
import type { Tier } from '../types.ts';
import { bgFrag, bgVert, cardFrag, cardVert, edgeFrag, edgeVert, ptsFrag, ptsVert } from './shaders.ts';
import type { Face } from './textures.ts';
import { pacer } from '../pace.ts';

const W = 2.5, H = 4, R = 0.17, DEPTH = 0.035;

export const PASS_TIERS: Record<Tier, { dpr: number; aa: boolean; intro: number; dust: number; fps: number }> = {
  medium: { dpr: 1.5, aa: true, intro: 1800, dust: 500, fps: 0 },
  low: { dpr: 1, aa: false, intro: 700, dust: 200, fps: 30 },
};

export interface Pose {
  rx: number;
  ry: number;
  light: [number, number, number];
}

export interface CardView {
  /** `mat` is the material index (0 paper … 4 obsidian, see shaders.ts). */
  setFaces(front: Face, back: Face, accent: [number, number, number], mat: number): void;
  /** Upgrade ceremony: the old front face and material, and how far the new one has swept (0–1). */
  setUpgrade(old: { face: Face; mat: number } | null, mix: number): void;
  /** Pointer or tilt in -1..1 (x right, y up). null = idle. */
  setPointer(p: { x: number; y: number } | null): void;
  flip(): void;
  side(): 'front' | 'back';
  /** Fixed pose and time for ?shot= states; stops the loop. */
  freeze(pose: Pose & { back?: boolean; t?: number; intro?: number }): void;
  setTier(t: Tier): void;
  start(): void;
  pause(p: boolean): void;
  /** Renders the card alone on a transparent canvas of w×h at `pose`. */
  still(w: number, h: number, pose: Pose & { back?: boolean }): HTMLCanvasElement;
  /** CSS-pixel position of a point on the current face, in card uv (0..1, y up). */
  anchor(u: number, v: number): { x: number; y: number; z: number };
  onFrame?: (dt: number, info: { calls: number; speed: number; intro: number }) => void;
  renderer: THREE.WebGLRenderer;
}

function roundedRect(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function tex(c: HTMLCanvasElement, renderer: THREE.WebGLRenderer) {
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

export function createCard(canvas: HTMLCanvasElement, tier: Tier): CardView {
  let cfg = PASS_TIERS[tier];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: cfg.aa, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.dpr));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

  const accent = new THREE.Vector3(0.5, 0.9, 1.0);
  const light = new THREE.Vector3(2, 3, 6);
  const shared = {
    uLight: { value: light }, uAccent: { value: accent }, uIntro: { value: 0 }, uTime: { value: 0 },
    uMat: { value: 3 }, uMatFrom: { value: 3 }, uMix: { value: 1 },
  };

  // Backdrop
  const bg = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: bgVert,
      fragmentShader: bgFrag,
      depthWrite: false,
      uniforms: { ...shared, uRes: { value: new THREE.Vector2(1, 1) }, uLightS: { value: new THREE.Vector2() } },
    }),
  );
  bg.frustumCulled = false;
  bg.renderOrder = -1;
  scene.add(bg);

  // Card
  const geo = new THREE.ExtrudeGeometry(roundedRect(W, H, R), {
    depth: DEPTH, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3, curveSegments: 10,
  });
  geo.translate(0, 0, -DEPTH / 2);
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  blank.needsUpdate = true;
  const faceMat = new THREE.ShaderMaterial({
    vertexShader: cardVert,
    fragmentShader: cardFrag,
    uniforms: {
      ...shared,
      uSize: { value: new THREE.Vector2(W, H) },
      tInkF: { value: blank }, tMaskF: { value: blank }, tInkB: { value: blank }, tMaskB: { value: blank }, tInkO: { value: blank }, tMaskO: { value: blank },
      uFoil: { value: 1 },
      uSweep: { value: 0.5 },
      uTexel: { value: new THREE.Vector2(1.5 / 500, 1.5 / 800) },
    },
  });
  const edgeMat = new THREE.ShaderMaterial({ vertexShader: edgeVert, fragmentShader: edgeFrag, uniforms: shared });
  const card = new THREE.Mesh(geo, [faceMat, edgeMat]);
  const pivot = new THREE.Group();
  pivot.add(card);
  scene.add(pivot);

  // Intro particles: start scattered, land on the card face, fade.
  const ptsMat = new THREE.ShaderMaterial({
    vertexShader: ptsVert,
    fragmentShader: ptsFrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...shared, uPx: { value: 30 }, uDust: { value: 0 } },
  });
  const dustMat = ptsMat.clone();
  dustMat.uniforms = { ...shared, uPx: ptsMat.uniforms.uPx, uDust: { value: 1 } };
  let intro: THREE.Points | null = null;
  let dust: THREE.Points | null = null;

  function buildPoints() {
    for (const p of [intro, dust]) if (p) { p.parent?.remove(p); p.geometry.dispose(); }
    const n = cfg.intro;
    const pos = new Float32Array(n * 3), start = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set([(Math.random() - 0.5) * W, (Math.random() - 0.5) * H, DEPTH], i * 3);
      const a = Math.random() * Math.PI * 2, rr = 2.5 + Math.random() * 4;
      start.set([Math.cos(a) * rr, Math.sin(a) * rr * 0.8, (Math.random() - 0.3) * 4], i * 3);
      seed[i] = 1 - (pos[i * 3 + 1] / H + 0.5); // top lands first, like the scan
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aStart', new THREE.BufferAttribute(start, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    intro = new THREE.Points(g, ptsMat);
    intro.frustumCulled = false;
    pivot.add(intro);

    const m = cfg.dust;
    const dp = new Float32Array(m * 3), ds = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      dp.set([(Math.random() - 0.5) * 12, (Math.random() - 0.5) * 9, -3 + Math.random() * 5], i * 3);
      ds[i] = Math.random();
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    dg.setAttribute('aStart', new THREE.BufferAttribute(dp, 3));
    dg.setAttribute('aSeed', new THREE.BufferAttribute(ds, 1));
    dust = new THREE.Points(dg, dustMat);
    dust.frustumCulled = false;
    scene.add(dust);
  }
  buildPoints();

  // ---- sizing -----------------------------------------------------------------------
  function fit(w: number, h: number) {
    camera.aspect = w / h;
    // Fit the card to 70% of height or 74% of width, whichever is tighter.
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dH = H / (0.7 * 2 * tan);
    const dW = W / (0.74 * 2 * tan * camera.aspect);
    camera.position.set(0, 0, Math.max(dH, dW));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    (bg.material.uniforms.uRes.value as THREE.Vector2).set(w, h);
    ptsMat.uniforms.uPx.value = h * renderer.getPixelRatio() * 0.012 * (camera.position.z / 12);
  }
  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    fit(w, h);
  }
  addEventListener('resize', resize);
  resize();

  // ---- physics -----------------------------------------------------------------------
  const st = { rx: 0, ry: 0, vx: 0, vy: 0, flip: 0, vflip: 0, flipTarget: 0 };
  let pointer: { x: number; y: number } | null = null;
  let t = 0, introT = 0, frozen = false, paused = false, running = false, last = 0, acc = 0;

  function applyPose(rx: number, ry: number, flip: number, time: number, lx?: [number, number, number]) {
    pivot.rotation.set(rx, flip + ry, Math.sin(time * 0.5) * 0.015);
    pivot.position.y = Math.sin(time * 0.8) * 0.06;
    const pop = Math.sin(Math.min(1, Math.abs(st.flipTarget - flip) / Math.PI) * Math.PI);
    pivot.position.z = pop * 0.6;
    if (lx) light.set(...lx);
    // Sweep follows how the card faces the light.
    faceMat.uniforms.uSweep.value = 0.7 + Math.sin(ry) * 0.9 - Math.sin(rx) * 0.8 + (light.x - 2) * 0.05;
    const ls = light.clone().project(camera);
    (bg.material.uniforms.uLightS.value as THREE.Vector2).set(ls.x, ls.y);
  }

  function step(dt: number) {
    t += dt;
    introT = Math.min(1, introT + dt / 2.6);
    shared.uTime.value = t;
    shared.uIntro.value = introT;
    const idle = !pointer;
    const tx = idle ? Math.sin(t * 0.37) * 0.1 : -pointer!.y * 0.42;
    const ty = idle ? Math.sin(t * 0.29) * 0.16 : pointer!.x * 0.55;
    const k = 38, c = 7.5;
    st.vx += ((tx - st.rx) * k - st.vx * c) * dt;
    st.vy += ((ty - st.ry) * k - st.vy * c) * dt;
    st.rx += st.vx * dt;
    st.ry += st.vy * dt;
    // Flip: stiffer spring, light damping → a little overshoot and settle.
    st.vflip += ((st.flipTarget - st.flip) * 70 - st.vflip * 9.5) * dt;
    st.flip += st.vflip * dt;
    const lx: [number, number, number] = [
      (pointer ? pointer.x : Math.sin(t * 0.21)) * 4.5,
      (pointer ? pointer.y : 0.5 + Math.cos(t * 0.17) * 0.5) * 4 + 1,
      6,
    ];
    light.lerp(new THREE.Vector3(...lx), Math.min(1, dt * 4));
    applyPose(st.rx, st.ry, st.flip, t);
  }

  const pace = pacer();
  function frame(now: number) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (paused || frozen || !pace(now)) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    if (cfg.fps) {
      acc += dt;
      if (acc < 1 / cfg.fps - 0.002) return;
      step(acc);
      acc = 0;
    } else step(dt);
    renderer.render(scene, camera);
    view.onFrame?.(dt, {
      calls: renderer.info.render.calls,
      speed: Math.hypot(st.vx, st.vy) + Math.abs(st.vflip) * 0.2,
      intro: introT,
    });
  }

  const view: CardView = {
    renderer,
    setFaces(front, back, acc3, mat) {
      const u = faceMat.uniforms;
      for (const key of ['tInkF', 'tMaskF', 'tInkB', 'tMaskB']) if (u[key].value !== blank) u[key].value.dispose();
      u.tInkF.value = tex(front.ink, renderer);
      u.tMaskF.value = tex(front.mask, renderer);
      u.tInkB.value = tex(back.ink, renderer);
      u.tMaskB.value = tex(back.mask, renderer);
      accent.set(...acc3);
      shared.uMat.value = mat;
      if (frozen) renderer.render(scene, camera);
    },
    setUpgrade(old, mix) {
      const u = faceMat.uniforms;
      if (old) {
        for (const key of ['tInkO', 'tMaskO']) if (u[key].value !== blank) u[key].value.dispose();
        u.tInkO.value = tex(old.face.ink, renderer);
        u.tMaskO.value = tex(old.face.mask, renderer);
        shared.uMatFrom.value = old.mat;
      }
      shared.uMix.value = mix;
      if (frozen) renderer.render(scene, camera);
    },
    anchor(u, v) {
      const p = new THREE.Vector3((u - 0.5) * W, (v - 0.5) * H, DEPTH);
      if (view.side() === 'back') p.set(-p.x, p.y, -DEPTH);
      pivot.updateMatrixWorld();
      p.applyMatrix4(pivot.matrixWorld).project(camera);
      return { x: (p.x * 0.5 + 0.5) * canvas.clientWidth, y: (0.5 - p.y * 0.5) * canvas.clientHeight, z: p.z };
    },
    setPointer(p) {
      pointer = p;
    },
    flip() {
      st.flipTarget += Math.PI;
    },
    side() {
      return Math.round(st.flipTarget / Math.PI) % 2 ? 'back' : 'front';
    },
    freeze(pose) {
      frozen = true;
      t = pose.t ?? 2;
      introT = pose.intro ?? 1;
      shared.uTime.value = t;
      shared.uIntro.value = introT;
      st.flip = st.flipTarget = pose.back ? Math.PI : 0;
      applyPose(pose.rx, pose.ry, st.flip, t, pose.light);
      renderer.render(scene, camera);
    },
    setTier(nt) {
      cfg = PASS_TIERS[nt];
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.dpr));
      resize();
      buildPoints();
    },
    start() {
      if (running) return;
      running = true;
      requestAnimationFrame(frame);
    },
    pause(p) {
      paused = p;
      last = 0;
    },
    still(w, h, pose) {
      const prevRatio = renderer.getPixelRatio();
      const size = renderer.getSize(new THREE.Vector2());
      const saved = { rot: pivot.rotation.clone(), pos: pivot.position.clone(), light: light.clone(), intro: shared.uIntro.value, mix: shared.uMix.value, flip: st.flip, ft: st.flipTarget };
      bg.visible = false;
      if (dust) dust.visible = false;
      if (intro) intro.visible = false;
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      fit(w, h);
      // Pull the camera in so the card fills more of the still.
      camera.position.multiplyScalar(0.86);
      shared.uIntro.value = 1;
      shared.uMix.value = 1;
      st.flip = st.flipTarget = pose.back ? Math.PI : 0;
      applyPose(pose.rx, pose.ry, st.flip, 0, pose.light);
      pivot.position.set(0, 0, 0);
      renderer.render(scene, camera);
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      out.getContext('2d')!.drawImage(canvas, 0, 0);
      // Restore the live view.
      bg.visible = true;
      if (dust) dust.visible = true;
      if (intro) intro.visible = true;
      st.flip = saved.flip;
      st.flipTarget = saved.ft;
      light.copy(saved.light);
      shared.uIntro.value = saved.intro;
      shared.uMix.value = saved.mix;
      renderer.setPixelRatio(prevRatio);
      renderer.setSize(size.x, size.y, false);
      fit(size.x, size.y);
      pivot.rotation.copy(saved.rot);
      pivot.position.copy(saved.pos);
      renderer.render(scene, camera);
      return out;
    },
  };
  return view;
}
