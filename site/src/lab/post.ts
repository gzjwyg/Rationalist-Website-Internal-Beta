// Post pass (medium tier): film grain, vignette and the cursor lens — a radial bend around the
// pointer with a thin chromatic-aberration ring. Cheaper (and far smaller to bundle) than three's
// EffectComposer stack.

import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
} from 'three';

const QUAD_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function createPost(renderer: WebGLRenderer) {
  // 8-bit colour is enough without bloom; MSAA keeps the contour lines clean.
  const full = new WebGLRenderTarget(1, 1, { minFilter: LinearFilter, magFilter: LinearFilter, samples: 4 });

  const tri = new BufferGeometry();
  tri.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const cam = new OrthographicCamera();
  const quad = new Mesh(tri);
  quad.frustumCulled = false;
  const quadScene = new Scene().add(quad);

  const composite = new ShaderMaterial({
    uniforms: {
      tSrc: { value: null },
      uTime: { value: 0 },
      uLens: { value: new Vector3(0.5, 0.5, 0) },
      uAspect: { value: 1 },
    },
    vertexShader: QUAD_VS,
    fragmentShader: /* glsl */ `
      uniform sampler2D tSrc; uniform float uTime;
      uniform vec3 uLens; uniform float uAspect; varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        // Lens: push the image outward inside radius R (a bulge), zero at the centre and the rim.
        vec2 d = vUv - uLens.xy;
        vec2 da = vec2(d.x * uAspect, d.y);
        float r = length(da);
        float R = 0.11 + uLens.z * 0.07;
        float prof = r < R ? sin(3.14159 * r / R) : 0.0;
        vec2 dir = r > 1e-4 ? d / r : vec2(0.0);
        vec2 off = -dir * prof * uLens.z * 0.028;
        // Chromatic aberration only in a thin band just inside the rim.
        float band = smoothstep(R * 0.7, R * 0.97, r) * step(r, R);
        float ca = band * 0.9;
        vec3 c = vec3(texture2D(tSrc, vUv + off * (1.0 + ca)).r, texture2D(tSrc, vUv + off).g, texture2D(tSrc, vUv + off * (1.0 - ca)).b);
        vec2 cav = dir * band * uLens.z * 0.006;
        c.r = mix(c.r, texture2D(tSrc, vUv + off + cav).r, band);
        c.b = mix(c.b, texture2D(tSrc, vUv + off - cav).b, band);
        float rim = exp(-pow((r - R) / 0.0025, 2.0)) * uLens.z;
        c += rim * vec3(0.3, 0.12, 0.0) + exp(-pow((r - R - 0.005) / 0.0022, 2.0)) * uLens.z * vec3(0.0, 0.12, 0.2);
        float v = smoothstep(1.25, 0.35, length(vUv - 0.5) * 1.6);
        c *= mix(0.62, 1.0, v);
        c += (hash(vUv * 1000.0 + fract(uTime) * 91.0) - 0.5) * 0.035;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  quad.material = composite;

  return {
    setSize(w: number, h: number) {
      full.setSize(w, h);
    },
    /** lens = (u, v, strength) in screen uv. */
    render(scene: Scene, camera: Camera, time: number, lens: Vector3) {
      renderer.setRenderTarget(full);
      renderer.render(scene, camera);
      composite.uniforms.tSrc.value = full.texture;
      composite.uniforms.uTime.value = time;
      composite.uniforms.uLens.value.copy(lens);
      composite.uniforms.uAspect.value = full.width / Math.max(1, full.height);
      renderer.setRenderTarget(null);
      renderer.render(quadScene, cam);
    },
    dispose() {
      full.dispose();
      composite.dispose();
    },
  };
}
