// The map: glass nodes, soft halos, thin links, orbit rings and drifting dust.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LineLoop,
  LineSegments,
  Matrix4,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { LabData } from './types.ts';

export const MAP_Y = 10;

export const COLORS = {
  line: new Color('#ece9e1'),
  amber: new Color('#f5b400'),
  cyan: new Color('#2bb7d0'),
};

const DOMAIN_TINT: Record<string, string> = {
  rationality: '#ece9e1',
  bias: '#e3d6c0',
  'ai-safety': '#9fdbe6',
  ea: '#bfe3b0',
  community: '#d9c6e3',
  hpmor: '#8a8c90',
};

const FOG = /* glsl */ `float fogOf(float d) { return exp(-pow(d / 230.0, 2.0)); }`;

const glassMaterial = () =>
  new ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vN;
      varying vec3 vView;
      varying vec3 vColor;
      varying float vDepth;
      mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
      mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
      void main() {
        float id = float(gl_InstanceID);
        mat3 r = rotY(uTime * 0.4 + id) * rotX(uTime * 0.27 + id * 1.7);
        vec3 p = r * position;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * mat3(instanceMatrix) * (r * normal));
        vView = normalize(-mv.xyz);
        vColor = instanceColor;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vView;
      varying vec3 vColor;
      varying float vDepth;
      ${FOG}
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), vView)), 2.2);
        // Mostly transparent faces, bright rims: reads as glass rather than stone.
        float facet = 0.035 + 0.09 * pow(abs(vN.y), 3.0);
        vec3 c = vColor * (facet + f * 1.25);
        gl_FragColor = vec4(c * fogOf(vDepth), 1.0);
      }`,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });

const pointsMaterial = (scale: number) =>
  new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: scale } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      uniform float uTime;
      uniform float uScale;
      varying vec3 vColor;
      varying float vDepth;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vColor = aColor;
        vDepth = -mv.z;
        gl_PointSize = aSize * uScale / max(vDepth, 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vDepth;
      ${FOG}
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-d * d * 4.0) * (1.0 - d);
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor * a * fogOf(vDepth), 1.0);
      }`,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });

const lineMaterial = () =>
  new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aT;
      varying vec3 vColor;
      varying float vT;
      varying float vDepth;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vColor = aColor;
        vT = aT;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vT;
      varying float vDepth;
      ${FOG}
      void main() {
        // A faint pulse travels along each link.
        float pulse = pow(1.0 - fract(vT - uTime * 0.25), 12.0);
        gl_FragColor = vec4(vColor * (0.55 + pulse * 1.4) * fogOf(vDepth) * uOpacity, 1.0);
      }`,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });

export type NodeState = 0 | 1 | 2 | 3; // 0 normal, 1 dimmed, 2 hovered, 3 selected

export function createConstellation(data: LabData, pixelScale: number) {
  const group = new Group();
  const count = data.nodes.length;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count * 3; i++) positions[i] = data.pos[i] + (i % 3 === 1 ? MAP_Y : 0);
  const at = (i: number) => new Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
  const base = data.nodes.map((n) => new Color(DOMAIN_TINT[n.domain] ?? '#ece9e1'));
  const isName = data.nodes.map((n) => n.kind === 'name');
  const termCount = isName.indexOf(true) < 0 ? count : isName.indexOf(true);

  // Glass nodes.
  const glass = new InstancedMesh(new IcosahedronGeometry(1, 0), glassMaterial(), count);
  const m = new Matrix4();
  data.nodes.forEach((n, i) => {
    const s = n.kind === 'name' ? 0.4 : 0.72;
    m.makeScale(s, s, s).setPosition(at(i));
    glass.setMatrixAt(i, m);
  });
  glass.frustumCulled = false;

  // Halos (one point per node) carry the hover/selection glow.
  const haloGeo = new BufferGeometry();
  haloGeo.setAttribute('position', new BufferAttribute(positions, 3));
  const haloColor = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
  const haloSize = new BufferAttribute(new Float32Array(count), 1).setUsage(DynamicDrawUsage);
  haloGeo.setAttribute('aColor', haloColor);
  haloGeo.setAttribute('aSize', haloSize);
  const halos = new Points(haloGeo, pointsMaterial(pixelScale));
  halos.frustumCulled = false;

  // Links: see_also / note mentions in cyan, cluster neighbours in faint white.
  const L = data.links.length / 3;
  const linkPos = new Float32Array(L * 6);
  const linkColor = new BufferAttribute(new Float32Array(L * 6), 3).setUsage(DynamicDrawUsage);
  const linkT = new Float32Array(L * 2);
  for (let k = 0; k < L; k++) {
    const a = data.links[k * 3], b = data.links[k * 3 + 1];
    linkPos.set(at(a).toArray(), k * 6);
    linkPos.set(at(b).toArray(), k * 6 + 3);
    const phase = (k * 0.618) % 1;
    linkT[k * 2] = phase;
    linkT[k * 2 + 1] = phase + 1;
  }
  const linkGeo = new BufferGeometry();
  linkGeo.setAttribute('position', new BufferAttribute(linkPos, 3));
  linkGeo.setAttribute('aColor', linkColor);
  linkGeo.setAttribute('aT', new BufferAttribute(linkT, 1));
  const links = new LineSegments(linkGeo, lineMaterial());
  links.frustumCulled = false;

  // Faint halo ring for HP names.
  const nameRing = makeCircle(70, 192, MAP_Y, new Color('#5c5f64'));

  group.add(nameRing, links, glass, halos);

  const state = new Uint8Array(count);
  const tmp = new Color();
  function paint() {
    const anyDim = state.some((s) => s === 1);
    for (let i = 0; i < count; i++) {
      const s = state[i];
      const c = s === 3 ? COLORS.amber : s === 2 ? COLORS.amber : base[i];
      const k = s === 1 ? 0.18 : isName[i] ? 0.45 : 1;
      tmp.copy(c).multiplyScalar(k * (s >= 2 ? 1.6 : 1));
      glass.setColorAt(i, tmp);
      haloColor.setXYZ(i, tmp.r * 0.5, tmp.g * 0.5, tmp.b * 0.5);
      haloSize.setX(i, s === 3 ? 9 : s === 2 ? 7 : isName[i] ? 2.2 : 4.5);
    }
    for (let k = 0; k < L; k++) {
      const a = data.links[k * 3], b = data.links[k * 3 + 1], kind = data.links[k * 3 + 2];
      const hot = state[a] >= 2 || state[b] >= 2;
      const dim = anyDim && (state[a] === 1 || state[b] === 1) && !hot;
      tmp.copy(hot ? COLORS.amber : kind === 0 ? COLORS.cyan : COLORS.line).multiplyScalar(hot ? 0.9 : dim ? 0.04 : kind === 0 ? 0.45 : 0.16);
      linkColor.setXYZ(k * 2, tmp.r, tmp.g, tmp.b);
      linkColor.setXYZ(k * 2 + 1, tmp.r, tmp.g, tmp.b);
    }
    glass.instanceColor!.needsUpdate = true;
    haloColor.needsUpdate = true;
    haloSize.needsUpdate = true;
    linkColor.needsUpdate = true;
  }
  paint();

  return {
    group,
    positions,
    termCount,
    count,
    at,
    setState(next: (i: number) => NodeState) {
      for (let i = 0; i < count; i++) state[i] = next(i);
      paint();
    },
    showNames(on: boolean) {
      glass.count = on ? count : termCount;
      haloGeo.setDrawRange(0, on ? count : termCount);
      nameRing.visible = on;
    },
    setPixelScale(s: number) {
      (halos.material as ShaderMaterial).uniforms.uScale.value = s;
    },
    tick(t: number) {
      for (const o of [glass, halos, links]) (o.material as ShaderMaterial).uniforms.uTime.value = t;
    },
  };
}

export function makeCircle(radius: number, segments: number, y: number, color: Color, opacity = 1) {
  const pts = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.set([Math.cos(a) * radius, 0, Math.sin(a) * radius], i * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pts, 3));
  const colors = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i++) colors.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('aColor', new BufferAttribute(colors, 3));
  g.setAttribute('aT', new BufferAttribute(new Float32Array(segments).map((_, i) => i / segments), 1));
  const mat = lineMaterial();
  mat.uniforms.uOpacity.value = opacity;
  const loop = new LineLoop(g, mat);
  loop.position.y = y;
  loop.frustumCulled = false;
  return loop;
}

/** Orbit rings with small amber dots: the 3D continuation of the SVG rings in the authorisation step. */
export function createRings() {
  const tmpV = new Vector3();
  const group = new Group();
  const radii = [1, 1, 1];
  const rings = radii.map((_, i) => {
    const ring = makeCircle(1, 160, 0, COLORS.line, i === 1 ? 0.9 : 0.6);
    ring.rotation.x = Math.PI / 2; // circle lies in the group's XY plane, facing +Z
    const holder = new Group();
    holder.add(ring);
    group.add(holder);
    return holder;
  });
  const dotGeo = new BufferGeometry();
  const dotPos = new Float32Array(9);
  dotGeo.setAttribute('position', new BufferAttribute(dotPos, 3));
  dotGeo.setAttribute('aColor', new BufferAttribute(new Float32Array([1, 0.7, 0, 1, 0.7, 0, 1, 0.7, 0]), 3));
  dotGeo.setAttribute('aSize', new BufferAttribute(new Float32Array([1.6, 1.6, 1.6]), 1));
  const dots = new Points(dotGeo, pointsMaterial(1));
  dots.frustumCulled = false;
  group.add(dots);
  return {
    group,
    rings,
    setPixelScale(v: number) {
      (dots.material as ShaderMaterial).uniforms.uScale.value = v;
    },
    /** Angle of ring i's dot at time t (shared with the SVG rings). */
    dotAngle: (i: number, t: number) => t * (0.6 + i * 0.25) + i * 2.1,
    /** Place each ring's dot on the ring itself (holder matrices must be current). */
    setDots(t: number) {
      rings.forEach((h, i) => {
        const a = t * (0.6 + i * 0.25) + i * 2.1;
        tmpV.set(Math.cos(a), Math.sin(a), 0).applyMatrix4(h.matrix);
        dotPos.set([tmpV.x, tmpV.y, tmpV.z], i * 3);
      });
      dotGeo.attributes.position.needsUpdate = true;
    },
    setOpacity(o: number) {
      for (const h of rings) ((h.children[0] as LineLoop).material as ShaderMaterial).uniforms.uOpacity.value = o;
    },
  };
}

/** Background dust: tier decides how many are drawn. */
export function createDust(max: number) {
  const pos = new Float32Array(max * 3);
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < max; i++) pos.set([(r() - 0.5) * 400, r() * 120 - 30, (r() - 0.5) * 400], i * 3);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  const col = new Float32Array(max * 3).fill(0.35);
  g.setAttribute('aColor', new BufferAttribute(col, 3));
  g.setAttribute('aSize', new BufferAttribute(new Float32Array(max).map(() => 0.4 + r() * 0.8), 1));
  const p = new Points(g, pointsMaterial(1));
  p.frustumCulled = false;
  return {
    points: p,
    setCount(n: number) {
      g.setDrawRange(0, Math.min(n, max));
    },
    setPixelScale(v: number) {
      (p.material as ShaderMaterial).uniforms.uScale.value = v;
    },
  };
}
