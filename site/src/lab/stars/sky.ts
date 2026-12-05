// The WebGL2 starfield, lazy-loaded once the page has painted. Raw WebGL keeps the chunk small.
// Passes: Milky Way bake (once) → sky/planet → stars → path → chapter stars → post (tone map + hold light).

import { makeCatalogue } from './catalogue.ts';
import { cross, dirFrom, GAL_BASIS, norm, SUN } from './director.ts';
import type { V3 } from './director.ts';
import type { Layout } from './layout.ts';
import { CH_FS, CH_VS, MW_FS, PATH_FS, PATH_VS, POST_FS, QUAD_VS, SKY_FS, STAR_FS, STAR_VS } from './shaders.ts';
import type { ChapterStar, Tier } from './types.ts';

export const TIER_STARS: Record<Tier, number> = { low: 40000, medium: 120000 };
const TIER_DPR: Record<Tier, number> = { low: 1, medium: 1.5 };
const MW_SIZE: Record<Tier, [number, number]> = { low: [3072, 768], medium: [4096, 1024] };
const MW_B = 0.85;

export interface View {
  yaw: number;
  pitch: number;
  alt: number;
  tanY: number;
  ground: number;
  hills: number;
  exposure: number;
  reveal: number;
  /** 0..1 press-and-hold radiance; holdAt in CSS px. */
  hold: number;
  holdAt: [number, number];
  hover: number;
  sel: number;
  time: number;
  /** Overall fade (skip / cuts). */
  fade: number;
  /** Chapters lit along the read path so far (arrival); large = all. */
  lit: number;
  /** Hyperspace: streak speed 0..1, tunnel glow, distance travelled, procedural star opacity. */
  warp: [number, number, number, number];
  /** A shooting star: endpoints as directions, head position 0..1, brightness. */
  meteor: { a: V3; b: V3; u: number; i: number } | null;
}

export interface Sky {
  /** Chapter star directions in the local frame, for picking and labels. */
  dirs: V3[];
  render(v: View): void;
  /** Screen position (CSS px) of a local direction, or null if behind or off screen. */
  project(d: V3): [number, number] | null;
  setChapters(stars: ChapterStar[]): void;
  /** Re-place the chapter stars and the path (resize, rotation, spiral ↔ river). */
  setLayout(l: Layout): void;
  setTier(t: Tier): void;
  resize(): void;
  stats(): { draws: number; stars: number };
  /** Centre of the constellation in the local frame. */
  centre: V3;
}

function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
  const u: Record<string, WebGLUniformLocation> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i)!.name;
    u[name] = gl.getUniformLocation(p, name)!;
  }
  const attr = (name: string) => gl.getAttribLocation(p, name);
  return { p, u, attr };
}

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

export interface SkyOptions {
  host: HTMLElement;
  tier: Tier;
  frozen: boolean;
  layout: Layout;
  chapters: ChapterStar[];
  centre: { yaw: number; pitch: number };
  onProgress?(p: number): void;
}

export async function createSky(o: SkyOptions): Promise<Sky> {
  const canvas = document.createElement('canvas');
  canvas.className = 'st-canvas';
  o.host.prepend(canvas);
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: o.frozen, powerPreference: 'high-performance' });
  if (!gl) throw new Error('no webgl2');
  const floatOk = !!gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('OES_texture_float_linear');
  const maxPoint = (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array)[1] || 64;
  let tier = o.tier;
  let draws = 0;

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  function quadVao(prog: ReturnType<typeof compile>) {
    const vao = gl!.createVertexArray()!;
    gl!.bindVertexArray(vao);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, quad);
    const loc = prog.attr('aPos');
    gl!.enableVertexAttribArray(loc);
    gl!.vertexAttribPointer(loc, 2, gl!.FLOAT, false, 0, 0);
    return vao;
  }

  // ---- Milky Way bake, in strips so no single draw stalls the GPU ----------------------
  const mwProg = compile(gl, QUAD_VS, MW_FS);
  quadVao(mwProg); // stays bound for the bake below
  const [mwW, mwH] = MW_SIZE[tier].map((v) => Math.min(v, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number));
  const mwTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, mwTex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, mwW, mwH);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const mwFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, mwFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mwTex, 0);
  gl.useProgram(mwProg.p);
  gl.uniform1f(mwProg.u.uB, MW_B);
  const STRIPS = 8;
  for (let i = 0; i < STRIPS; i++) {
    const x0 = Math.floor((i * mwW) / STRIPS), x1 = Math.floor(((i + 1) * mwW) / STRIPS);
    gl.viewport(x0, 0, x1 - x0, mwH);
    gl.uniform4f(mwProg.u.uRect, x0 / mwW, 0, (x1 - x0) / mwW, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    o.onProgress?.(0.2 + (0.6 * (i + 1)) / STRIPS);
    if (!o.frozen) await frame();
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // ---- Programs -----------------------------------------------------------------------
  const sky = compile(gl, QUAD_VS, SKY_FS);
  const skyVao = quadVao(sky);
  const post = compile(gl, QUAD_VS, POST_FS);
  const postVao = quadVao(post);

  // Stars: built for the chosen tier; a lower tier simply draws a prefix (order is random).
  const starProg = compile(gl, STAR_VS, STAR_FS);
  const cat = makeCatalogue(TIER_STARS[tier]);
  const starVao = gl.createVertexArray();
  gl.bindVertexArray(starVao);
  const attrib = (prog: ReturnType<typeof compile>, name: string, data: ArrayBufferView, size: number, type: number, normalized = false) => {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const loc = prog.attr(name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, type, normalized, 0, 0);
    return buf;
  };
  attrib(starProg, 'aDir', cat.dir, 3, gl.FLOAT);
  attrib(starProg, 'aFlux', cat.flux, 2, gl.FLOAT);
  attrib(starProg, 'aCol', cat.rgb, 3, gl.UNSIGNED_BYTE, true);
  let starCount = cat.count;

  // Chapter stars and the path. Spiral: gnomonic projection around the constellation centre.
  // River: along the meridian at the centre's azimuth, x across it.
  const centre = dirFrom(o.centre.yaw, o.centre.pitch);
  const right = norm(cross(centre, [0, 1, 0]));
  const up = cross(right, centre);
  const hz: V3 = [Math.sin(o.centre.yaw), 0, -Math.cos(o.centre.yaw)];
  let layout = o.layout;
  const toDir = (x: number, y: number): V3 =>
    layout.kind === 'river'
      ? norm([hz[0] * Math.cos(y) + right[0] * x, Math.sin(y), hz[2] * Math.cos(y) + right[2] * x])
      : norm([centre[0] + right[0] * x + up[0] * y, centre[1] + right[1] * x + up[1] * y, centre[2] + right[2] * x + up[2] * y]);
  const dirs: V3[] = [];

  const chProg = compile(gl, CH_VS, CH_FS);
  const chVao = gl.createVertexArray();
  const pathProg = compile(gl, PATH_VS, PATH_FS);
  const pathVao = gl.createVertexArray();
  const buf = (prog: ReturnType<typeof compile>, name: string, size: number) => {
    const b = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    const loc = prog.attr(name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    return b;
  };
  gl.bindVertexArray(chVao);
  const chDirBuf = buf(chProg, 'aDir', 3);
  const chBuf = buf(chProg, 'aIS', 2);
  gl.bindVertexArray(pathVao);
  const pDirBuf = buf(pathProg, 'aDir', 3);
  const pNextBuf = buf(pathProg, 'aNext', 3);
  const pathBuf = buf(pathProg, 'aSLS', 3);
  gl.bindVertexArray(null);
  let P = layout.path;
  let chState = new Float32Array(0);
  let pSLS = new Float32Array(0);
  let dots = 5;
  let chapters = o.chapters;
  const upload = (b: WebGLBuffer, data: Float32Array) => {
    gl!.bindBuffer(gl!.ARRAY_BUFFER, b);
    gl!.bufferData(gl!.ARRAY_BUFFER, data, gl!.STATIC_DRAW);
  };

  function setLayout(l: Layout) {
    layout = l;
    P = l.path;
    dirs.length = 0;
    dirs.push(...l.pts.map(([x, y]) => toDir(x, y)));
    upload(chDirBuf, new Float32Array(dirs.flat()));
    chState = new Float32Array(dirs.length * 2);
    const pDir = new Float32Array(P.length * 6);
    const pNext = new Float32Array(P.length * 6);
    pSLS = new Float32Array(P.length * 6);
    P.forEach((p, i) => {
      const d = toDir(p.x, p.y);
      const q = P[i + 1] ?? { x: 2 * p.x - P[i - 1].x, y: 2 * p.y - P[i - 1].y };
      const nd = toDir(q.x, q.y);
      for (let k = 0; k < 2; k++) {
        pDir.set(d, i * 6 + k * 3);
        pNext.set(nd, i * 6 + k * 3);
        pSLS.set([p.s, 0, k ? 1 : -1], i * 6 + k * 3);
      }
    });
    upload(pDirBuf, pDir);
    upload(pNextBuf, pNext);
    // Unread path dots: about five per chapter on the 122-star spiral, same spacing on short works.
    const pts = l.pts;
    let pathLen = 0;
    for (let i = 1; i < pts.length; i++) pathLen += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    dots = l.kind === 'river' ? 5 : pts.length > 1 ? Math.max(5, Math.round((5 * pathLen) / (pts.length - 1) / 0.035)) : 5;
    setChapters(chapters);
  }

  function setChapters(stars: ChapterStar[]) {
    chapters = stars;
    stars.forEach((s, i) => chState.set([i, s.state], i * 2));
    upload(chBuf, chState);
    // A segment is lit when both ends are read; the next stop catches a fading half.
    P.forEach((p, i) => {
      const a = stars[Math.floor(p.s)], b = stars[Math.min(stars.length - 1, Math.floor(p.s) + 1)];
      const lit = a?.state === 2 && (b?.state === 2 || p.s === stars.length - 1) ? 1 : 0;
      pSLS[i * 6 + 1] = pSLS[i * 6 + 4] = lit;
    });
    upload(pathBuf, pSLS);
  }
  setLayout(o.layout);

  // ---- HDR target -----------------------------------------------------------------------
  let W = 1, H = 1, dpr = 1;
  const hdrTex = gl.createTexture();
  const hdrFbo = gl.createFramebuffer();
  function resize() {
    dpr = Math.min(devicePixelRatio || 1, TIER_DPR[tier]);
    W = Math.max(1, Math.round(canvas.clientWidth * dpr));
    H = Math.max(1, Math.round(canvas.clientHeight * dpr));
    canvas.width = W;
    canvas.height = H;
    gl!.bindTexture(gl!.TEXTURE_2D, hdrTex);
    if (floatOk) gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA16F, W, H, 0, gl!.RGBA, gl!.HALF_FLOAT, null);
    else gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, W, H, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.NEAREST);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.NEAREST);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, hdrFbo);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, hdrTex, 0);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
  }
  resize();

  // ---- Camera ---------------------------------------------------------------------------
  const vp = new Float32Array(16);
  const camM = new Float32Array(9);
  let cam = { f: [0, 0, -1] as V3, r: [1, 0, 0] as V3, u: [0, 1, 0] as V3, tanX: 1, tanY: 1 };
  function setCamera(v: View) {
    // Right stays horizontal, so the camera can pitch on over the zenith (the river does).
    const f = dirFrom(v.yaw, v.pitch);
    const r: V3 = [Math.cos(v.yaw), 0, Math.sin(v.yaw)];
    const u = cross(r, f);
    const tanY = v.tanY, tanX = (tanY * W) / H;
    cam = { f, r, u, tanX, tanY };
    const n = 0.01, fa = 10, A = (fa + n) / (n - fa), B = (2 * fa * n) / (n - fa);
    for (let j = 0; j < 3; j++) {
      vp[j * 4] = r[j] / tanX;
      vp[j * 4 + 1] = u[j] / tanY;
      vp[j * 4 + 2] = -A * f[j];
      vp[j * 4 + 3] = f[j];
    }
    vp.set([0, 0, B, 0], 12);
    camM.set([...r, ...u, -f[0], -f[1], -f[2]]);
  }
  function project(d: V3): [number, number] | null {
    const w = d[0] * cam.f[0] + d[1] * cam.f[1] + d[2] * cam.f[2];
    if (w <= 0.05) return null;
    const x = (d[0] * cam.r[0] + d[1] * cam.r[1] + d[2] * cam.r[2]) / w / cam.tanX;
    const y = (d[0] * cam.u[0] + d[1] * cam.u[1] + d[2] * cam.u[2]) / w / cam.tanY;
    return [(x * 0.5 + 0.5) * canvas.clientWidth, (0.5 - y * 0.5) * canvas.clientHeight];
  }

  const [gx, gy, gz] = GAL_BASIS;
  const loc2gal = new Float32Array([gx[0], gy[0], gz[0], gx[1], gy[1], gz[1], gx[2], gy[2], gz[2]]);
  const gal2loc = new Float32Array([...gx, ...gy, ...gz]);

  function render(v: View) {
    draws = 0;
    setCamera(v);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, hdrFbo);
    gl!.viewport(0, 0, W, H);
    gl!.disable(gl!.BLEND);

    gl!.useProgram(sky.p);
    gl!.bindVertexArray(skyVao);
    gl!.activeTexture(gl!.TEXTURE0);
    gl!.bindTexture(gl!.TEXTURE_2D, mwTex);
    gl!.uniform1i(sky.u.uMW, 0);
    gl!.uniformMatrix3fv(sky.u.uCam, false, camM);
    gl!.uniformMatrix3fv(sky.u.uLoc2Gal, false, loc2gal);
    gl!.uniform2f(sky.u.uTan, cam.tanX, cam.tanY);
    gl!.uniform2f(sky.u.uRes, W, H);
    gl!.uniform1f(sky.u.uAlt, v.alt);
    gl!.uniform1f(sky.u.uGround, v.ground);
    gl!.uniform1f(sky.u.uHills, v.hills);
    gl!.uniform1f(sky.u.uExp, v.exposure);
    gl!.uniform1f(sky.u.uTime, v.time);
    gl!.uniform1f(sky.u.uMWGain, 0.68 * (1 + v.hold * 0.8));
    gl!.uniform1f(sky.u.uB, MW_B);
    gl!.uniform3fv(sky.u.uSun, SUN);
    gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
    draws++;

    // Everything else adds light through the sky's transmittance (destination alpha).
    gl!.enable(gl!.BLEND);
    gl!.blendFuncSeparate(gl!.DST_ALPHA, gl!.ONE, gl!.ZERO, gl!.ONE);
    gl!.useProgram(starProg.p);
    gl!.bindVertexArray(starVao);
    gl!.uniformMatrix4fv(starProg.u.uVP, false, vp);
    gl!.uniformMatrix3fv(starProg.u.uGal2Loc, false, gal2loc);
    gl!.uniform1f(starProg.u.uGain, v.exposure * (1 + v.hold * 1.6) * 0.9);
    gl!.uniform1f(starProg.u.uTime, v.time);
    gl!.uniform1f(starProg.u.uAtmo, v.ground);
    gl!.uniform1f(starProg.u.uDpr, dpr);
    gl!.uniform1f(starProg.u.uMaxSize, maxPoint);
    gl!.uniform1f(starProg.u.uB, MW_B);
    gl!.uniform1i(starProg.u.uMW, 0);
    gl!.drawArrays(gl!.POINTS, 0, starCount);
    draws++;

    if (v.reveal > 0) {
      const rev = v.reveal * (dirs.length + 2);
      gl!.useProgram(pathProg.p);
      gl!.bindVertexArray(pathVao);
      gl!.uniformMatrix4fv(pathProg.u.uVP, false, vp);
      gl!.uniform2f(pathProg.u.uRes, canvas.clientWidth / 2, canvas.clientHeight / 2);
      gl!.uniform1f(pathProg.u.uTime, v.time);
      gl!.uniform1f(pathProg.u.uReveal, rev);
      gl!.uniform1f(pathProg.u.uFade, 1);
      gl!.uniform1f(pathProg.u.uDots, dots);
      gl!.uniform1f(pathProg.u.uLit, v.lit);
      gl!.uniform1f(pathProg.u.uRiver, layout.kind === 'river' ? 1 : 0);
      gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, P.length * 2);
      draws++;

      gl!.useProgram(chProg.p);
      gl!.bindVertexArray(chVao);
      gl!.uniformMatrix4fv(chProg.u.uVP, false, vp);
      gl!.uniform1f(chProg.u.uTime, v.time);
      gl!.uniform1f(chProg.u.uReveal, rev);
      gl!.uniform1f(chProg.u.uHover, v.hover);
      gl!.uniform1f(chProg.u.uSel, v.sel);
      gl!.uniform1f(chProg.u.uDpr, dpr);
      gl!.uniform1f(chProg.u.uMaxSize, maxPoint);
      gl!.uniform1f(chProg.u.uGain, 1 + v.hold * 0.8);
      gl!.uniform1f(chProg.u.uLit, v.lit);
      gl!.uniform1f(chProg.u.uSpike, layout.kind === 'river' ? 0.45 : 1);
      gl!.drawArrays(gl!.POINTS, 0, dirs.length);
      draws++;
    }

    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.disable(gl!.BLEND);
    gl!.viewport(0, 0, W, H);
    gl!.useProgram(post.p);
    gl!.bindVertexArray(postVao);
    gl!.bindTexture(gl!.TEXTURE_2D, hdrTex);
    gl!.uniform1i(post.u.uScene, 0);
    gl!.uniform2f(post.u.uRes, W, H);
    gl!.uniform2f(post.u.uHoldAt, v.holdAt[0] * dpr, H - v.holdAt[1] * dpr);
    gl!.uniform1f(post.u.uHold, v.hold);
    gl!.uniform1f(post.u.uTime, v.time);
    gl!.uniform1f(post.u.uFade, v.fade);
    // Streak only while the sun sits on the limb in view.
    const sp = v.ground < 0.5 ? project(SUN) : null;
    const streak = sp ? Math.min(1, (1 - v.ground) * 1.2) : 0;
    gl!.uniform3f(post.u.uSunPx, sp ? sp[0] * dpr : 0, sp ? H - sp[1] * dpr : 0, streak);
    gl!.uniform4fv(post.u.uWarp, v.warp);
    // Shooting star: project head and tail each frame so it stays put in the sky.
    const m = v.meteor;
    const slerp = (u: number): V3 => norm([0, 1, 2].map((j) => m!.a[j] + (m!.b[j] - m!.a[j]) * u) as V3);
    const mh = m ? project(slerp(m.u)) : null;
    const mt = m ? project(slerp(Math.max(0, m.u - 0.4))) : null;
    const ok = mh && mt;
    gl!.uniform4f(post.u.uMet, ok ? mt[0] * dpr : 0, ok ? H - mt[1] * dpr : 0, ok ? mh[0] * dpr : 0, ok ? H - mh[1] * dpr : 0);
    gl!.uniform2f(post.u.uMetI, ok ? m!.i : 0, dpr);
    gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
    draws++;
  }

  return {
    dirs,
    centre,
    render,
    project,
    setChapters,
    setLayout,
    setTier(t) {
      tier = t;
      starCount = Math.min(cat.count, TIER_STARS[t]);
      resize();
    },
    resize,
    stats: () => ({ draws, stars: starCount }),
  };
}
