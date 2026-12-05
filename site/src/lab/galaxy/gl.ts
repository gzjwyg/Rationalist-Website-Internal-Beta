// Raw WebGL2 renderer for the galaxy map: territory field (MRT splats), disc, dust, hyperlanes,
// rings and systems. main.ts owns the state; this module turns per-frame arrays into pixels.

import { EXTENT } from './layout.ts';
import * as S from './shaders.ts';

export type Mat4 = Float32Array;

export function perspective(fovy: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

export function lookAt(eye: number[], center: number[], up: number[]): Mat4 {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let l = Math.hypot(zx, zy, zz) || 1;
  zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1;
  xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ]);
}

export function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}

function hexRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export { hexRgb };

export interface Frame {
  vp: Mat4;
  px: number;
  dpr: number;
  time: number;
  open: number;
  fill: number;
  border: number;
  grid: number;
  fieldDirty: boolean;
  /** Splats: x, y, sigma, strength, faction (5 floats each). */
  splats: Float32Array;
  splatCount: number;
  /** Lane vertices: x, y, t, seed, r, g, b, a (8 floats each). */
  lanes: Float32Array;
  laneVerts: number;
  /** Rings: x, y, radius, width, r, g, b, a, dash (9 floats each). */
  rings: Float32Array;
  ringCount: number;
  /** Points: x, y, z, size, r, g, b, a, kind, flash (10 floats each); stars then planets. */
  points: Float32Array;
  starCount: number;
  planetCount: number;
}

export class Renderer {
  gl: WebGL2RenderingContext;
  draws = 0;
  private p: Record<string, { prog: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }> = {};
  private quad: WebGLBuffer;
  private vao: Record<string, WebGLVertexArrayObject> = {};
  private buf: Record<string, WebGLBuffer> = {};
  private dustCount = 0;
  private darkStart = 0;
  private fbo: WebGLFramebuffer;
  private tex: WebGLTexture[] = [];
  private fsize: number;
  private colors: Float32Array;

  constructor(
    public canvas: HTMLCanvasElement,
    factionColors: string[],
    fieldSize: number,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.fsize = fieldSize;
    this.colors = new Float32Array(24);
    factionColors.slice(0, 8).forEach((c, i) => this.colors.set(hexRgb(c), i * 3));
    this.prog('splat', S.SPLAT_VS, S.SPLAT_FS, ['uExt']);
    this.prog('disc', S.DISC_VS, S.DISC_FS, ['uVP', 'uExt', 'uF0', 'uF1', 'uCol', 'uTime', 'uOpen', 'uFill', 'uBorder', 'uGrid']);
    this.prog('dust', S.DUST_VS, S.DUST_FS, ['uVP', 'uPx', 'uOpen', 'uTime', 'uMaxPx', 'uDpr']);
    this.prog('lane', S.LANE_VS, S.LANE_FS, ['uVP', 'uTime']);
    this.prog('ring', S.RING_VS, S.RING_FS, ['uVP', 'uTime']);
    this.prog('sys', S.SYS_VS, S.SYS_FS, ['uVP', 'uPx', 'uDpr']);

    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    // Field targets.
    this.fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    for (let i = 0; i < 2; i++) {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fieldSize, fieldSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
      this.tex.push(t);
    }
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // VAOs.
    this.vao.splat = this.instanced('splat', [[1, 4, 0], [2, 1, 16]], 20);
    this.vao.ring = this.instanced('ring', [[1, 4, 0], [2, 4, 16], [3, 1, 32]], 36);
    this.vao.disc = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao.disc);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vao.dust = this.plain('dust', [[0, 4, 0], [1, 4, 16]], 32);
    this.vao.lane = this.plain('lane', [[0, 4, 0], [1, 4, 16]], 32);
    this.vao.sys = this.plain('sys', [[0, 4, 0], [1, 4, 16], [2, 2, 32]], 40);
    gl.bindVertexArray(null);
  }

  private prog(name: string, vs: string, fs: string, uniforms: string[]) {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(prog)}`);
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (const n of uniforms) u[n] = gl.getUniformLocation(prog, n);
    this.p[name] = { prog, u };
  }

  /** Quad corners at location 0 plus a per-instance buffer. attrs: [location, size, byte offset]. */
  private instanced(name: string, attrs: number[][], stride: number) {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const b = (this.buf[name] = gl.createBuffer()!);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    for (const [loc, size, off] of attrs) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
      gl.vertexAttribDivisor(loc, 1);
    }
    return vao;
  }

  private plain(name: string, attrs: number[][], stride: number) {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const b = (this.buf[name] = gl.createBuffer()!);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    for (const [loc, size, off] of attrs) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
    }
    return vao;
  }

  /** Dust: 8 floats per point; points from `darkFrom` on are drawn as absorbing dark lanes. */
  setDust(data: Float32Array, darkFrom: number) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.dust);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    this.dustCount = data.length / 8;
    this.darkStart = darkFrom;
  }

  private upload(name: string, data: Float32Array, floats: number) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf[name]);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, floats), gl.DYNAMIC_DRAW);
  }

  render(f: Frame) {
    const gl = this.gl;
    this.draws = 0;
    if (f.fieldDirty) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.viewport(0, 0, this.fsize, this.fsize);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (f.splatCount) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        const p = this.p.splat;
        gl.useProgram(p.prog);
        gl.uniform1f(p.u.uExt, EXTENT);
        this.upload('splat', f.splats, f.splatCount * 5);
        gl.bindVertexArray(this.vao.splat);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, f.splatCount);
        this.draws++;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.004, 0.006, 0.014, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);

    // Dust: bright additive, then dark lanes that absorb.
    let p = this.p.dust;
    gl.useProgram(p.prog);
    gl.uniformMatrix4fv(p.u.uVP, false, f.vp);
    gl.uniform1f(p.u.uPx, f.px);
    gl.uniform1f(p.u.uOpen, f.open);
    gl.uniform1f(p.u.uTime, f.time);
    gl.uniform1f(p.u.uMaxPx, 90 * f.dpr);
    gl.uniform1f(p.u.uDpr, f.dpr);
    gl.bindVertexArray(this.vao.dust);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, this.darkStart);
    gl.blendFuncSeparate(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.drawArrays(gl.POINTS, this.darkStart, this.dustCount - this.darkStart);
    this.draws += 2;

    // Disc.
    p = this.p.disc;
    gl.useProgram(p.prog);
    gl.uniformMatrix4fv(p.u.uVP, false, f.vp);
    gl.uniform1f(p.u.uExt, EXTENT);
    gl.uniform3fv(p.u.uCol, this.colors);
    gl.uniform1f(p.u.uTime, f.time);
    gl.uniform1f(p.u.uOpen, f.open);
    gl.uniform1f(p.u.uFill, f.fill);
    gl.uniform1f(p.u.uBorder, f.border);
    gl.uniform1f(p.u.uGrid, f.grid);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[0]);
    gl.uniform1i(p.u.uF0, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[1]);
    gl.uniform1i(p.u.uF1, 1);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao.disc);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.draws++;

    gl.blendFunc(gl.ONE, gl.ONE);
    if (f.laneVerts) {
      p = this.p.lane;
      gl.useProgram(p.prog);
      gl.uniformMatrix4fv(p.u.uVP, false, f.vp);
      gl.uniform1f(p.u.uTime, f.time);
      this.upload('lane', f.lanes, f.laneVerts * 8);
      gl.bindVertexArray(this.vao.lane);
      gl.drawArrays(gl.LINES, 0, f.laneVerts);
      this.draws++;
    }
    if (f.ringCount) {
      p = this.p.ring;
      gl.useProgram(p.prog);
      gl.uniformMatrix4fv(p.u.uVP, false, f.vp);
      gl.uniform1f(p.u.uTime, f.time);
      this.upload('ring', f.rings, f.ringCount * 9);
      gl.bindVertexArray(this.vao.ring);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, f.ringCount);
      this.draws++;
    }
    const n = f.starCount + f.planetCount;
    if (n) {
      p = this.p.sys;
      gl.useProgram(p.prog);
      gl.uniformMatrix4fv(p.u.uVP, false, f.vp);
      gl.uniform1f(p.u.uPx, f.px);
      gl.uniform1f(p.u.uDpr, f.dpr);
      this.upload('sys', f.points, n * 10);
      gl.bindVertexArray(this.vao.sys);
      gl.drawArrays(gl.POINTS, 0, f.starCount);
      this.draws++;
      if (f.planetCount) {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArrays(gl.POINTS, f.starCount, f.planetCount);
        this.draws++;
      }
    }
    gl.bindVertexArray(null);
  }
}
