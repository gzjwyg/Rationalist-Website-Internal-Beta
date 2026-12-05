// Warp streaks: one velocity-aligned line per GPU particle, read from the same position texture.
// The tail sits further along the camera's forward axis, so under perspective every streak points
// at the vanishing point: radial light lines for free, whatever the particles are doing.

import { AdditiveBlending, BufferAttribute, BufferGeometry, LineSegments, ShaderMaterial, Vector3 } from 'three';
import type { Texture } from 'three';

const VS = /* glsl */ `
uniform sampler2D tPos;
uniform vec3 uFwd;
uniform float uLen;
uniform float uWarp;
uniform float uGain;
attribute vec2 ref;
attribute float tail;
varying float vA;
varying vec3 vColor;
void main() {
  vec3 p = texture2D(tPos, ref).xyz;
  float r = fract(sin(dot(ref, vec2(12.9898, 78.233))) * 43758.5453);
  p += uFwd * uLen * (0.55 + 0.9 * r) * tail;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  // Near streaks are bright and long, far ones fade into the blue haze.
  vA = (1.0 - tail * 0.92) * smoothstep(2.5, 16.0, depth) * exp(-pow(depth / 240.0, 2.0)) * uWarp * uGain;
  vColor = mix(vec3(1.0, 0.86, 0.6), vec3(0.45, 0.72, 1.0), clamp(tail * 0.7 + uWarp * 0.6, 0.0, 1.0));
  if (r > 0.93) vColor = vec3(0.6, 0.95, 1.0);
  gl_Position = projectionMatrix * mv;
}`;

const FS = /* glsl */ `
varying float vA;
varying vec3 vColor;
void main() { gl_FragColor = vec4(vColor * vA, 1.0); }`;

export function createStreaks(size: number) {
  const n = size * size;
  const ref = new Float32Array(n * 4);
  const tail = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const u = ((i % size) + 0.5) / size, v = (Math.floor(i / size) + 0.5) / size;
    ref.set([u, v, u, v], i * 4);
    tail[i * 2 + 1] = 1;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 6), 3));
  geo.setAttribute('ref', new BufferAttribute(ref, 2));
  geo.setAttribute('tail', new BufferAttribute(tail, 1));
  const material = new ShaderMaterial({
    uniforms: {
      tPos: { value: null as Texture | null },
      uFwd: { value: new Vector3(0, 0, -1) },
      uLen: { value: 0 },
      uWarp: { value: 0 },
      // Additive lines: keep the total light roughly constant whatever the particle count.
      uGain: { value: Math.min(0.5, 0.42 * Math.sqrt(9216 / n)) },
    },
    vertexShader: VS,
    fragmentShader: FS,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
  const lines = new LineSegments(geo, material);
  lines.frustumCulled = false;
  lines.renderOrder = 11;
  lines.visible = false;
  return {
    lines,
    size,
    /** k = 0..1 warp intensity, len = streak length in world units. */
    update(tPos: Texture, fwd: Vector3, k: number, len: number) {
      material.uniforms.tPos.value = tPos;
      material.uniforms.uFwd.value.copy(fwd);
      material.uniforms.uLen.value = len;
      material.uniforms.uWarp.value = k;
      lines.visible = k > 0.002;
    },
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
}
