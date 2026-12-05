// The white void: floor, light, the monolith park laid out in domain districts, the orbit camera
// that glides through it, picking, and the correction sequence (ghost slab → particles → approved).

import * as THREE from 'three';
import { buildAtlas, MONO, SANS, type Atlas, type Rect } from './atlas.ts';
import { createGlyphMesh, createGlyphShared, type GlyphItem, type GlyphMesh } from './glyphs.ts';
import { DISTRICTS, type LexTerm } from './data.ts';

export interface ParkOptions {
  layers: number;
  shadow: number;
  dpr: number;
  aa: boolean;
  particles: number;
  atlasScale: number;
  march: boolean;
}

export interface Placed {
  term: LexTerm;
  index: number;
  district: number;
  /** Bottom-centre of the glyph face, world. */
  pos: THREE.Vector3;
  yaw: number;
  size: number;
  width: number;
  box: THREE.Box3;
}

export interface DistrictInfo {
  key: string;
  x0: number;
  x1: number;
  z1: number;
  count: number;
}

export const INK = '#151515';
const SIDE = '#c9c9c5';
const RED = '#ff3b1f';
const RED_SIDE = '#b8260f';
const FLOOR = '#efefec';
export const SKY = '#f7f7f5';
const PLINTH_H = 0.34;
const DEPTH = 0.26;

/** Per correction cycle, seconds. */
export const CYCLE = 3.6;

export function createPark(canvas: HTMLCanvasElement, terms: LexTerm[], o: ParkOptions) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: o.aa, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, o.dpr));
  renderer.shadowMap.enabled = o.shadow > 0;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(SKY);

  const scene = new THREE.Scene();
  // Fog follows the camera distance: the park fades in ordered rows behind the subject, and
  // recedes harder while a term is under calibration.
  const FOG = { near: -1, far: 55, nearF: 1, farF: 30 };
  scene.fog = new THREE.Fog(SKY, 22, 78);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 260);

  // ---- Atlas --------------------------------------------------------------------------
  const zhs: string[] = [];
  const ens: string[] = [];
  for (const t of terms) {
    zhs.push(t.zh, ...t.zv, ...t.za);
    ens.push(t.en);
  }
  ens.push('ACCEPTED VARIANT', 'REJECTED');
  const atlas: Atlas = buildAtlas(zhs, ens, o.atlasScale);
  const tex = new THREE.CanvasTexture(atlas.canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const shared = createGlyphShared(tex, atlas.canvas.width, atlas.canvas.height, DISTRICTS.length);

  // ---- Light --------------------------------------------------------------------------
  scene.add(new THREE.HemisphereLight('#ffffff', '#d9d9d4', 2.1));
  const sun = new THREE.DirectionalLight('#ffffff', 2.3);
  sun.castShadow = o.shadow > 0;
  if (o.shadow) {
    sun.shadow.mapSize.set(o.shadow, o.shadow);
    const c = sun.shadow.camera;
    c.left = -22;
    c.right = 22;
    c.top = 22;
    c.bottom = -22;
    c.near = 1;
    c.far = 90;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 4;
  }
  scene.add(sun, sun.target);
  const SUN_OFF = new THREE.Vector3(-20, 19, 13);

  // ---- Floor: a faint metrology grid that fades into the white -------------------------
  const gc = document.createElement('canvas');
  gc.width = gc.height = 512;
  const gg = gc.getContext('2d')!;
  gg.fillStyle = FLOOR;
  gg.fillRect(0, 0, 512, 512);
  gg.fillStyle = 'rgba(0,0,0,0.05)';
  for (let i = 0; i < 10; i++) gg.fillRect(i * 51.2, 0, 1, 512), gg.fillRect(0, i * 51.2, 512, 1);
  gg.fillStyle = 'rgba(0,0,0,0.13)';
  gg.fillRect(0, 0, 2, 512);
  gg.fillRect(0, 0, 512, 2);
  const gtex = new THREE.CanvasTexture(gc);
  gtex.wrapS = gtex.wrapT = THREE.RepeatWrapping;
  gtex.repeat.set(60, 60);
  gtex.anisotropy = tex.anisotropy;
  gtex.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ map: gtex, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(80, 0, -20);
  floor.receiveShadow = true;
  scene.add(floor);

  // ---- Layout: each district is a grid of columns and rows with clear aisles -------------
  // Column widths come from the widest slab in each column; rows open up with depth so that,
  // seen from the default camera, each row stands clear above the one in front of it.
  const placed: Placed[] = [];
  const districts: DistrictInfo[] = [];
  const AISLE = 3.2;
  const KIND_RANK: Record<string, number> = { term: 0, title: 1, name: 2 };
  const rowZ = (r: number) => {
    let z = -2;
    for (let i = 0; i < r; i++) z -= 6.2 + i * 1.5;
    return z;
  };
  let x = 0;
  DISTRICTS.forEach((d, di) => {
    const list = terms.filter((t) => t.domain === d.key).sort((a, b) => (KIND_RANK[a.kind] ?? 3) - (KIND_RANK[b.kind] ?? 3));
    if (!list.length) return;
    const cols = Math.max(1, Math.min(list.length, Math.ceil(Math.sqrt(list.length * 1.5))));
    const dims = list.map((t) => {
      const r = atlas.zh.get(t.zh)!;
      const big = t.kind === 'term' ? 1.3 : t.kind === 'title' ? 1.05 : 0.9;
      const size = Math.min(big, (t.kind === 'term' ? 6.4 : 5.4) / r.aspect);
      return { size, w: r.aspect * size };
    });
    const colW = Array.from({ length: cols }, (_, c) => Math.max(...dims.filter((_, i) => i % cols === c).map((q) => q.w)));
    const colX: number[] = [];
    let cx = x;
    for (const w of colW) colX.push(cx + w / 2), (cx += w + AISLE);
    let rows = 0;
    list.forEach((t, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      rows = r;
      const p: Placed = {
        term: t,
        index: terms.indexOf(t),
        district: di,
        pos: new THREE.Vector3(colX[c], 0, rowZ(r)),
        yaw: 0,
        size: dims[i].size,
        width: dims[i].w,
        box: new THREE.Box3(),
      };
      placed.push(p);
    });
    const x1 = cx - AISLE;
    districts.push({ key: d.key, x0: x, x1, z1: rowZ(rows), count: list.length });
    x = x1 + 13;
  });
  const byIndex = new Map(placed.map((p) => [p.index, p]));
  const byId = new Map(placed.map((p) => [p.term.id, p]));

  const placeMatrix = (p: Placed, m = new THREE.Matrix4()) =>
    m.makeRotationY(p.yaw).setPosition(p.pos.x, PLINTH_H, p.pos.z);

  // Glyph monoliths.
  const glyphItems: GlyphItem[] = placed.map((p) => ({ rect: atlas.zh.get(p.term.zh)!, size: p.size, matrix: placeMatrix(p), term: p.index, district: p.district }));
  let glyphs = createGlyphMesh(glyphItems, shared, { layers: o.layers, depth: DEPTH, face: INK, side: SIDE, shadow: true, march: o.march });
  scene.add(glyphs.mesh);

  // Plinths: low white slabs carrying the English caption on their front edge.
  const plinthGeo = new THREE.BoxGeometry(1, 1, 1);
  plinthGeo.translate(0, 0.5, 0);
  const plinthInfo = new Float32Array(placed.length * 4);
  const plinthMat = new THREE.MeshStandardMaterial({ color: '#fbfbf9', roughness: 0.85 });
  const openU = { uOpen: shared.uOpen, uDistricts: shared.uDistricts };
  const riseChunk = `vec3 transformed = vec3(position);
    float lxStart = aInfo.z / max(uDistricts, 1.0) * 0.62;
    transformed.y -= (1.0 - smoothstep(lxStart, lxStart + 0.38, uOpen)) * 3.2 * aInfo.w;`;
  const riseVert = (s: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, openU);
    s.vertexShader = 'attribute vec4 aInfo; uniform float uOpen, uDistricts;\n' + s.vertexShader.replace('#include <begin_vertex>', riseChunk);
  };
  plinthMat.onBeforeCompile = riseVert;
  const plinthDepth = new THREE.MeshDepthMaterial();
  plinthDepth.onBeforeCompile = riseVert;
  const plinths = new THREE.InstancedMesh(plinthGeo, plinthMat, placed.length);
  plinths.customDepthMaterial = plinthDepth;
  plinths.castShadow = plinths.receiveShadow = true;
  plinths.frustumCulled = false;
  const pm = new THREE.Matrix4();
  const ps = new THREE.Matrix4();
  placed.forEach((p, i) => {
    const w = p.width + 0.5;
    const d = DEPTH * p.size + 0.7;
    ps.makeScale(w, PLINTH_H, d).setPosition(0, 0, -DEPTH * p.size * 0.5);
    pm.makeRotationY(p.yaw).setPosition(p.pos.x, 0, p.pos.z).multiply(ps);
    plinths.setMatrixAt(i, pm);
    plinthInfo.set([0, p.index, p.district, 1 / PLINTH_H], i * 4);
    const h = p.size + PLINTH_H;
    p.box.setFromCenterAndSize(new THREE.Vector3(p.pos.x, h / 2, p.pos.z - DEPTH * p.size * 0.5), new THREE.Vector3(w + 0.2, h + 0.1, d + 0.6));
  });
  plinthGeo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(plinthInfo, 4));
  scene.add(plinths);

  // English captions printed on the plinth fronts.
  const capItems: GlyphItem[] = placed.map((p) => {
    const r = atlas.en.get(p.term.en)!;
    const size = Math.min(0.21, (p.width + 0.3) / r.aspect);
    const m = new THREE.Matrix4().makeRotationY(p.yaw).setPosition(p.pos.x, 0, p.pos.z);
    m.multiply(new THREE.Matrix4().makeTranslation(0, (PLINTH_H - size) / 2, 0.351 + 0.002));
    return { rect: r, size, matrix: m, term: -10, district: p.district };
  });
  const caps = createGlyphMesh(capItems, shared, { layers: 1, depth: 0, face: '#2a2a2a', side: '#2a2a2a', flat: true });
  caps.mesh.receiveShadow = true;
  scene.add(caps.mesh);

  // Contact shadows: a soft dark pool under every plinth (baked ambient occlusion).
  const ac = document.createElement('canvas');
  ac.width = ac.height = 128;
  const ag = ac.getContext('2d')!;
  const grd = ag.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,0.5)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.2)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  ag.fillStyle = grd;
  ag.fillRect(0, 0, 128, 128);
  const aoMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(ac), transparent: true, depthWrite: false, opacity: 0.55 });
  const ao = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), aoMat, placed.length);
  placed.forEach((p, i) => {
    pm.makeRotationY(p.yaw).setPosition(p.pos.x, 0.004, p.pos.z - DEPTH * p.size * 0.5).multiply(ps.makeScale(p.width + 1.6, 1, DEPTH * p.size + 2.2));
    ao.setMatrixAt(i, pm);
  });
  ao.frustumCulled = false;
  ao.renderOrder = -1;
  scene.add(ao);

  // District plates painted on the floor in front of each district.
  const plates: THREE.MeshBasicMaterial[] = [];
  for (const [i, d] of districts.entries()) {
    const info = DISTRICTS.find((k) => k.key === d.key)!;
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = RED;
    g.font = `600 44px ${MONO}`;
    g.fillText(`D-${String(i + 1).padStart(2, '0')}`, 8, 60);
    g.fillStyle = 'rgba(20,20,20,0.55)';
    g.fillText(`${info.en} · ${d.count}`, 150, 60);
    g.font = `700 150px ${SANS}`;
    g.fillStyle = 'rgba(20,20,20,0.12)';
    g.fillText(info.zh, 0, 220);
    g.fillStyle = 'rgba(20,20,20,0.5)';
    g.fillRect(8, 80, 1000, 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = tex.anisotropy;
    const plateMat = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
    plates.push(plateMat);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), plateMat);
    plate.rotation.x = -Math.PI / 2;
    plate.position.set(d.x0 + 6, 0.006, 2.2);
    scene.add(plate);
  }

  // ---- Selection: ghost slab, satellites, particles --------------------------------------
  let ghost: GlyphMesh | null = null;
  let sats: GlyphMesh | null = null;
  let satCount = 0;
  let selected: Placed | null = null;
  let forms: string[] = [];

  const pCount = o.particles;
  const pGeo = new THREE.BufferGeometry();
  const pFrom = new Float32Array(pCount * 3);
  const pTo = new Float32Array(pCount * 3);
  const pSeed = new Float32Array(pCount);
  for (let i = 0; i < pCount; i++) pSeed[i] = (Math.sin(i * 12.9898) * 43758.5453) % 1;
  pGeo.setAttribute('position', new THREE.BufferAttribute(pFrom, 3));
  pGeo.setAttribute('aTo', new THREE.BufferAttribute(pTo, 3));
  pGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 1));
  const pMat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uA: { value: 0 } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec3 aTo; attribute float aSeed;
      uniform float uT, uPx; varying float vK;
      void main() {
        float s = abs(aSeed);
        float k = clamp((uT - s * 0.35) / 0.65, 0.0, 1.0);
        k = k * k * (3.0 - 2.0 * k);
        vec3 p = mix(position, aTo, k);
        // Burst outwards first, then settle along a raised arc.
        vec3 burst = vec3(sin(s * 61.0), cos(s * 37.0) * 0.6 + 0.4, sin(s * 17.0)) * (0.9 + s);
        p += burst * sin(k * 3.14159) * 0.9;
        vK = k;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uPx * (2.2 + 2.5 * (1.0 - k)) * (12.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uA; varying float vK;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        if (dot(q, q) > 0.25) discard;
        vec3 c = mix(vec3(1.0, 0.231, 0.122), vec3(0.08), smoothstep(0.55, 1.0, vK));
        gl_FragColor = vec4(c, uA);
      }`,
  });
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  points.visible = false;
  scene.add(points);

  // Measurement lasers drawn in the scene: a level line, a plumb line, two converging beams from
  // emitters above the slab, and a translucent scanning plane sweeping across it.
  const laserPos = new Float32Array(6 * 2 * 3);
  const laserGeo = new THREE.BufferGeometry();
  laserGeo.setAttribute('position', new THREE.BufferAttribute(laserPos, 3));
  const laserMat = new THREE.LineBasicMaterial({ color: RED, transparent: true, fog: false });
  const laserLines = new THREE.LineSegments(laserGeo, laserMat);
  laserLines.frustumCulled = false;
  const scanMat = new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const scanPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2), scanMat);
  scanPlane.renderOrder = 2;
  laserLines.renderOrder = 3;
  laserLines.visible = scanPlane.visible = false;
  scene.add(laserLines, scanPlane);

  function updateLaser(u: number, box: THREE.Box3, time: number) {
    const on = u >= 0.12 && u < 0.52;
    laserLines.visible = scanPlane.visible = on;
    if (!on) return;
    const s = Math.min(1, (u - 0.12) / 0.3);
    const tri = s < 0.5 ? s * 2 : 2 - s * 2;
    const top = box.max.y + 0.7;
    const zf = box.max.z + 0.03;
    const zb = box.min.z - 0.6;
    const lx = box.min.x + (box.max.x - box.min.x) * s;
    const ly = box.max.y - (box.max.y - box.min.y) * tri;
    const ex = (box.max.x - box.min.x) / 2 + 3;
    const cx = (box.min.x + box.max.x) / 2;
    laserPos.set([
      box.min.x - 2.6, ly, zf, box.max.x + 2.6, ly, zf,
      lx, 0, zf, lx, top, zf,
      cx - ex, top + 2.6, zf + 2.2, lx, ly, zf,
      cx + ex, top + 2.6, zf + 2.2, lx, ly, zf,
      lx, 0, zb, lx, top, zb,
      lx, top, zf, lx, top, zb,
    ]);
    laserGeo.attributes.position.needsUpdate = true;
    // At the mismatch the beams stutter.
    laserMat.opacity = u < 0.42 ? 0.95 : Math.sin(time * 60) > 0 ? 1 : 0.2;
    scanPlane.position.set(lx, top / 2, (zf + zb) / 2);
    scanPlane.scale.set(zf - zb, top, 1);
    scanMat.opacity = u < 0.42 ? 0.14 : 0.22;
  }

  function fillParticles(fromRect: Rect, fromM: THREE.Matrix4, fromSize: number, toRect: Rect, toM: THREE.Matrix4, toSize: number) {
    const a = atlas.sample(fromRect, pCount, 3);
    const b = atlas.sample(toRect, pCount, 7);
    const v = new THREE.Vector3();
    for (let i = 0; i < pCount; i++) {
      v.set((a[i * 2] - fromRect.aspect / 2) * fromSize, a[i * 2 + 1] * fromSize, (pSeed[i] % 0.1) * 2 * DEPTH * fromSize * -1).applyMatrix4(fromM);
      pFrom.set([v.x, v.y, v.z], i * 3);
      v.set((b[i * 2] - toRect.aspect / 2) * toSize, b[i * 2 + 1] * toSize, 0.02).applyMatrix4(toM);
      pTo.set([v.x, v.y, v.z], i * 3);
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.aTo.needsUpdate = true;
  }

  function clearSelection() {
    ghost?.dispose();
    if (ghost) scene.remove(ghost.mesh);
    sats?.dispose();
    if (sats) scene.remove(sats.mesh);
    ghost = sats = null;
    selected = null;
    satCount = 0;
    shared.uSel.value = -1;
    shared.uReveal.value = 1;
    points.visible = false;
    laserLines.visible = scanPlane.visible = false;
  }

  /** Selects a term; `first` puts one avoided form (e.g. the searched one) first in the sequence. */
  function select(p: Placed | null, first: string | null = null) {
    clearSelection();
    cycleK = -1;
    if (!p) return;
    selected = p;
    forms = first ? [first, ...p.term.za.filter((f) => f !== first)] : [...p.term.za];
    // With avoided forms to correct, the plinth stands empty until the sequence re-forms the term.
    shared.uReveal.value = forms.length ? 0 : 1;
    shared.uSel.value = p.index;
    const v = p.term.zv.slice(0, 4);
    satCount = v.length;
    if (v.length) {
      const items = v.map((s) => ({ rect: atlas.zh.get(s)!, size: Math.min(0.42, 2.4 / atlas.zh.get(s)!.aspect), matrix: new THREE.Matrix4(), term: -2, district: 0 }));
      sats = createGlyphMesh(items, shared, { layers: Math.max(4, Math.round(o.layers * 0.6)), depth: DEPTH, face: INK, side: SIDE, shadow: true });
      scene.add(sats.mesh);
    }
  }

  // Ghost placement for correction cycle k: the first stands in the approved slab's place.
  function ghostMatrix(p: Placed, k: number) {
    const m = placeMatrix(p);
    if (k > 0) m.multiply(new THREE.Matrix4().makeTranslation(0, 0.25, 2.4));
    return m;
  }

  function setGhost(p: Placed, form: string, k: number) {
    ghost?.dispose();
    if (ghost) scene.remove(ghost.mesh);
    const r = atlas.zh.get(form)!;
    const size = Math.min(p.size, 7.6 / r.aspect);
    ghost = createGlyphMesh([{ rect: r, size, matrix: ghostMatrix(p, k), term: -3, district: 0 }], shared, {
      layers: o.layers,
      depth: DEPTH,
      face: RED,
      side: RED_SIDE,
      ghost: true,
      shadow: true,
      march: o.march,
    });
    scene.add(ghost.mesh);
    fillParticles(r, ghostMatrix(p, k), size, atlas.zh.get(p.term.zh)!, placeMatrix(p), p.size);
    return { size, width: r.aspect * size };
  }

  /**
   * Drives the correction at time e (seconds since it began) for the selected term.
   * Returns the cycle state for the HUD, or null when done or not applicable.
   */
  let cycleK = -1;
  let ghostDims = { size: 1, width: 1 };
  function correction(e: number, time: number): { k: number; u: number; form: string; ghost: THREE.Box3 } | null {
    const p = selected;
    if (!p || !forms.length) return null;
    const k = Math.floor(e / CYCLE);
    if (k >= forms.length) {
      if (ghost) {
        scene.remove(ghost.mesh);
        ghost.dispose();
        ghost = null;
      }
      points.visible = false;
      laserLines.visible = scanPlane.visible = false;
      shared.uReveal.value = 1;
      cycleK = forms.length;
      return null;
    }
    if (k !== cycleK) {
      cycleK = k;
      ghostDims = setGhost(p, forms[k], k);
    }
    const u = (e - k * CYCLE) / CYCLE;
    const g = ghost!.ghost;
    const seg = (a: number, b: number) => Math.min(1, Math.max(0, (u - a) / (b - a)));
    g.uGlitch.value = u < 0.12 ? 1 - seg(0, 0.12) * 0.6 : 0.35 + 0.65 * seg(0.4, 0.52) + 0.3 * Math.max(0, Math.sin(time * 9)) * (u < 0.4 ? 1 : 0);
    g.uCrack.value = seg(0.42, 0.5);
    g.uDissolve.value = seg(0.52, 0.72);
    ghost!.mesh.visible = u < 0.74 && (u > 0.1 || Math.sin(u * 300) > -0.2);
    shared.uReveal.value = k === 0 ? seg(0.66, 0.96) : 1;
    points.visible = u > 0.5 && u < 0.97;
    pMat.uniforms.uT.value = seg(0.52, 0.9);
    pMat.uniforms.uA.value = Math.min(seg(0.5, 0.56), 1 - seg(0.9, 0.97));
    const m = ghostMatrix(p, k);
    const c = new THREE.Vector3(0, ghostDims.size / 2, -DEPTH * ghostDims.size / 2).applyMatrix4(m);
    const box = new THREE.Box3().setFromCenterAndSize(c, new THREE.Vector3(ghostDims.width, ghostDims.size, DEPTH * ghostDims.size));
    updateLaser(u, box, time);
    return { k, u, form: forms[k], ghost: box };
  }


  const satM = new THREE.Matrix4();
  function animateSatellites(time: number) {
    if (!sats || !selected) return;
    const p = selected;
    const r = p.width / 2 + 1.3;
    for (let i = 0; i < satCount; i++) {
      const a = time * 0.35 + (i / satCount) * Math.PI * 2;
      const pos = new THREE.Vector3(p.pos.x + Math.cos(a) * r, PLINTH_H + p.size * (0.55 + 0.35 * Math.sin(a * 2 + i)), p.pos.z - DEPTH * p.size * 0.5 + Math.sin(a) * (r * 0.55));
      const yaw = Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z);
      satM.makeRotationY(yaw).setPosition(pos);
      sats.place(i, satM);
    }
  }

  // ---- Camera: an orbit rig around a target that glides along the park ------------------
  const rig = { tx: districts[0].x0 + 10, ty: 1.4, tz: -9, yaw: -0.42, pitch: 0.34, dist: 23 };
  const dest = { ...rig };
  const xMax = districts.at(-1)!.x1;
  const view = { offX: 0, offY: 0 };
  /** Transient camera moves layered over the rig (correction push-in, rejection jolt). */
  const fx = { dist: 1, yaw: 0, pitch: 0, roll: 0 };
  function applyCamera() {
    const pitch = rig.pitch + fx.pitch;
    const yaw = rig.yaw + fx.yaw;
    const dist = rig.dist * fx.dist;
    const cp = Math.cos(pitch);
    camera.position.set(rig.tx + Math.sin(yaw) * cp * dist, rig.ty + Math.sin(pitch) * dist, rig.tz + Math.cos(yaw) * cp * dist);
    camera.lookAt(rig.tx, rig.ty, rig.tz);
    if (fx.roll) camera.rotateZ(fx.roll);
    sun.position.set(rig.tx, 0, rig.tz).add(SUN_OFF);
    sun.target.position.set(rig.tx, 0, rig.tz);
  }

  let W = 1;
  let H = 1;
  function resize(w: number, h: number) {
    W = w;
    H = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    setOffset(view.offX, view.offY);
  }
  /** Shifts the projection centre so the subject sits beside a side panel / above a sheet. */
  function setOffset(ox: number, oy: number) {
    view.offX = ox;
    view.offY = oy;
    if (ox || oy) camera.setViewOffset(W, H, ox, oy, W, H);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  const ray = new THREE.Raycaster();
  function pick(nx: number, ny: number): Placed | null {
    ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
    let best: Placed | null = null;
    let bd = Infinity;
    const hit = new THREE.Vector3();
    for (const p of placed) {
      if (ray.ray.intersectBox(p.box, hit)) {
        const d = hit.distanceTo(ray.ray.origin);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
    }
    return best;
  }

  const v3 = new THREE.Vector3();
  function project(p: THREE.Vector3): { x: number; y: number; z: number } {
    v3.copy(p).project(camera);
    return { x: (v3.x * 0.5 + 0.5) * W, y: (-v3.y * 0.5 + 0.5) * H, z: v3.z };
  }

  /** Screen y of the horizon (for the CSS hairline). */
  function horizonY() {
    const f = new THREE.Vector3();
    camera.getWorldDirection(f);
    f.y = 0;
    f.normalize().multiplyScalar(200).add(camera.position);
    f.y = 0;
    return project(f).y;
  }

  /**
   * Review metric: screen rectangles of every slab that is still readable through the fog, and
   * the worst pairwise overlaps (intersection / smaller rectangle).
   */
  function overlaps(fogCut = 0.75) {
    const fog = scene.fog as THREE.Fog;
    const rects: { zh: string; x0: number; x1: number; y0: number; y1: number; a: number }[] = [];
    const c = new THREE.Vector3();
    for (const p of placed) {
      if (p === selected) continue;
      const hw = p.width / 2;
      const top = PLINTH_H + p.size;
      const q = [-hw, hw].flatMap((dx) => [0, top].map((y) => project(new THREE.Vector3(p.pos.x + dx, y, p.pos.z + 0.35))));
      if (q.some((v) => v.z > 1)) continue;
      const x0 = Math.min(...q.map((v) => v.x));
      const x1 = Math.max(...q.map((v) => v.x));
      const y0 = Math.min(...q.map((v) => v.y));
      const y1 = Math.max(...q.map((v) => v.y));
      if (x1 < 0 || x0 > W || y1 < 0 || y0 > H) continue;
      const d = c.set(p.pos.x, top / 2, p.pos.z).distanceTo(camera.position);
      if ((d - fog.near) / (fog.far - fog.near) > fogCut) continue;
      rects.push({ zh: p.term.zh, x0, x1, y0, y1, a: (x1 - x0) * (y1 - y0) });
    }
    const pairs: [number, string, string][] = [];
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const ix = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        const iy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        if (ix > 0 && iy > 0) pairs.push([(ix * iy) / Math.min(a.a, b.a), a.zh, b.zh]);
      }
    pairs.sort((a, b) => b[0] - a[0]);
    return { visible: rects.length, over10: pairs.filter((q) => q[0] > 0.1).length, worst: pairs.slice(0, 6).map((q) => `${q[1]}|${q[2]} ${(q[0] * 100).toFixed(0)}%`) };
  }

  function render(time: number, dt = 0) {
    shared.uTime.value = time;
    const f = selected ? 1 : 0;
    shared.uFocus.value = dt ? shared.uFocus.value + (f - shared.uFocus.value) * Math.min(1, dt * 3) : f;
    // While a term is under calibration the park recedes into the white sooner.
    const fog = scene.fog as THREE.Fog;
    const uf = shared.uFocus.value;
    const d = rig.dist * fx.dist;
    fog.near = d + FOG.near + (FOG.nearF - FOG.near) * uf;
    fog.far = d + FOG.far + (FOG.farF - FOG.far) * uf;
    for (const m of plates) m.opacity = 1 - shared.uFocus.value * 0.85;
    animateSatellites(time);
    applyCamera();
    renderer.render(scene, camera);
  }

  /** Runtime quality drop: fewer layers, a smaller shadow map, a lower pixel ratio. */
  function setQuality(q: Partial<ParkOptions>) {
    if (q.dpr !== undefined && q.dpr !== o.dpr) {
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.dpr));
      renderer.setSize(W, H, false);
      pMat.uniforms.uPx.value = renderer.getPixelRatio();
    }
    if (q.shadow !== undefined && q.shadow !== o.shadow) {
      if (q.shadow > 0) sun.shadow.mapSize.set(q.shadow, q.shadow);
      else sun.castShadow = false;
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    const rebuild = (q.layers !== undefined && q.layers !== o.layers) || (q.march !== undefined && q.march !== o.march);
    Object.assign(o, q);
    if (rebuild) {
      scene.remove(glyphs.mesh);
      glyphs.dispose();
      glyphs = createGlyphMesh(glyphItems, shared, { layers: o.layers, depth: DEPTH, face: INK, side: SIDE, shadow: true, march: o.march });
      scene.add(glyphs.mesh);
    }
  }

  return {
    renderer,
    setQuality,
    camera,
    placed,
    byId,
    byIndex,
    districts,
    shared,
    rig,
    dest,
    fx,
    xMax,
    resize,
    setOffset,
    overlaps,
    pick,
    project,
    horizonY,
    select,
    correction,
    get forms() {
      return forms;
    },
    render,
    get selected() {
      return selected;
    },
    plinthTop: PLINTH_H,
    depth: DEPTH,
  };
}

export type Park = ReturnType<typeof createPark>;
