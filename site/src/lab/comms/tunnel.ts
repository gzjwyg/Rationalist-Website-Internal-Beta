// The Signal Tunnel, in raw WebGL2 (no three.js: the whole page stays tiny).
// Rings are rows of a spectrum-history texture; ring k lives in row k mod N, so "scroll" alone
// decides which history sits where, and scrolling backwards visibly rewinds the tunnel.

import type { Tier } from '../types.ts';
import { BANDS, SHAPE } from './signal.ts';

export interface Packet {
  /** Seconds until this block is spoken (negative once it has been). */
  dt: number;
  n: number;
  speaker: number;
  label: string;
  /** SHAPE loudness samples (0..1) across the block: drawn as the shard's waveform glyph. */
  shape: number[];
}

export interface FrameInput {
  /** Current spectrum row (BANDS bytes). */
  row: Uint8Array;
  speaker: number;
  /** Row is seek static rather than signal. */
  noisy: boolean;
  /** Rings born per second. */
  rate: number;
  /** Current speaker, 0..1, eased by the caller. */
  tint: number;
  level: number;
  packets: Packet[];
  /** 0..1, the moment a packet bursts. */
  flash: number;
  flashSpeaker: number;
}

export interface Tunnel {
  frame(dt: number, input: FrameInput): void;
  /** Fills the whole tunnel from a function of ring age in seconds (screenshots, first paint). */
  fill(rate: number, fn: (age: number, row: Uint8Array) => { speaker: number; noisy: boolean }): void;
  /** Fast-forward (+1) or rewind (-1) the rings for a moment; u freezes the warp at a phase (shots). */
  warp(dir: 1 | -1, u?: number): void;
  setTier(t: Tier): void;
  resize(): void;
  drawCalls(): number;
  destroy(): void;
}

export const TUNNEL_TIERS: Record<Tier, { rings: number; segs: number; spokes: boolean; dust: number; dpr: number }> = {
  medium: { rings: 110, segs: 96, spokes: true, dust: 420, dpr: 1.5 },
  low: { rings: 64, segs: 64, spokes: false, dust: 200, dpr: 1 },
};

const R0 = 3.0;
const SP = 0.55;
const FOV = 72;
const AMBER = [1.0, 0.66, 0.12];
const CYAN = [0.18, 0.86, 1.0];
const WARP_RINGS = 70;
const WARP_SECONDS = 0.85;

// Shared by the ring, spoke and packet shaders, and mirrored in JS by pathAt().
const PATH = /* glsl */ `
vec2 pathAt(float k) { return vec2(sin(k * 0.031) * 1.7 + sin(k * 0.0123 + 1.0) * 2.1, cos(k * 0.027) * 1.3 + sin(k * 0.009) * 0.9); }
vec4 project(vec3 p) {
  float c = cos(uRoll), s = sin(uRoll);
  p.xy = mat2(c, s, -s, c) * p.xy;
  return uProj * vec4(p, 1.0);
}`;
const pathAt = (k: number): [number, number] => [
  Math.sin(k * 0.031) * 1.7 + Math.sin(k * 0.0123 + 1.0) * 2.1,
  Math.cos(k * 0.027) * 1.3 + Math.sin(k * 0.009) * 0.9,
];

const COMMON = /* glsl */ `#version 300 es
precision highp float;
uniform mat4 uProj;
uniform float uRoll, uScroll, uN, uLen, uTime, uTint;
uniform vec3 uColA, uColB;
const float R0 = ${R0.toFixed(2)};
const float SP = ${SP.toFixed(3)};
${PATH}
float fade(float depth) { return smoothstep(0.4, 4.0, depth) * exp(-depth / (uLen * 0.42)); }
`;

const RING_VS = COMMON + /* glsl */ `
uniform sampler2D uSpec;
uniform float uS, uSpoke;
in vec3 aV; // slot, seg, tip (spokes only)
out vec3 vCol;
void main() {
  float fl = floor(uScroll);
  float k = fl + aV.x;
  float row = mod(k, uN);
  float u = aV.y / uS;
  float band = 1.0 - abs(u * 2.0 - 1.0);
  vec4 s = texture(uSpec, vec2(band * 0.92 + 0.004, (row + 0.5) / uN));
  float amp = s.r;
  float ang = -1.5707963 + u * 6.2831853;
  float r = R0 * (1.0 + amp * 0.62);
  if (uSpoke > 0.5) r = mix(R0 * 0.985, r + 0.02, aV.z);
  float depth = (aV.x - (uScroll - fl)) * SP + 0.3;
  vec2 c = pathAt(k) - pathAt(uScroll + 2.0);
  vec3 p = vec3(c + vec2(cos(ang), sin(ang)) * r, -depth);
  gl_Position = project(p);
  vec3 col = mix(uColA, uColB, s.g);
  col = mix(col, vec3(0.85, 0.9, 1.0), s.b * 0.7);
  float b = (0.16 + amp * 1.5) * fade(depth);
  if (uSpoke > 0.5) b *= 0.55 * mix(0.35, 1.0, aV.z);
  vCol = col * b;
}`;

const LINE_FS = /* glsl */ `#version 300 es
precision mediump float;
in vec3 vCol;
out vec4 o;
void main() { o = vec4(vCol, 1.0); }`;

// Dust streaks: length follows the scroll velocity, so warps smear into lines.
const DUST_VS = COMMON + /* glsl */ `
uniform float uVel;
in vec4 aD; // angle, radius, z seed, tail
out vec3 vCol;
void main() {
  float z = mod(aD.z * uLen + uScroll * SP * 1.25, uLen);
  float depth = uLen - z;
  depth += aD.w * clamp(abs(uVel) * 0.025, 0.04, 6.0) * sign(uVel + 0.001);
  float k = uScroll + depth / SP;
  vec2 c = pathAt(k) - pathAt(uScroll + 2.0);
  vec3 p = vec3(c + vec2(cos(aD.x), sin(aD.x)) * aD.y, -max(depth, 0.31));
  gl_Position = project(p);
  vCol = mix(vec3(0.7, 0.8, 0.9), mix(uColA, uColB, uTint), 0.4) * fade(depth) * (0.5 - aD.w * 0.4);
}`;

// Packets: glyph-shards drawn as point sprites; the fragment shader cuts the shard shape.
const PKT_VS = COMMON + /* glsl */ `
uniform float uScale;
in vec4 aP; // x, y, depth, speaker
in float aG; // glow 0..1
in vec4 aW0, aW1; // waveform glyph
out vec3 vCol;
out float vG;
out vec4 vW0, vW1;
void main() {
  vec4 q = project(vec3(aP.xy, -aP.z));
  gl_Position = q;
  gl_PointSize = clamp(uScale * (0.9 + aG * 1.4) / max(q.w, 0.6), 10.0, 220.0);
  vCol = mix(uColA, uColB, aP.w);
  vW0 = aW0;
  vW1 = aW1;
  vG = aG * smoothstep(0.2, 1.4, aP.z) * exp(-aP.z / (uLen * 0.6)) + aG * 0.15;
}`;
const PKT_FS = /* glsl */ `#version 300 es
precision mediump float;
uniform float uTime;
in vec3 vCol;
in float vG;
in vec4 vW0, vW1;
out vec4 o;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  // The block's loudness as eight mirrored bars, upright while the frame spins around them.
  float cx = (p.x + 0.5) * 8.0;
  int i = int(clamp(floor(cx), 0.0, 7.0));
  float w = i < 4 ? vW0[i] : vW1[i - 4];
  float bar = step(abs(p.x), 0.5) * step(abs(fract(cx) - 0.5), 0.3) * smoothstep(0.04, 0.0, abs(p.y) - 0.04 - w * 0.46);
  float c = cos(uTime * 1.3), s = sin(uTime * 1.3);
  vec2 q = mat2(c, s, -s, c) * p;
  float d = abs(q.x) * 1.6 + abs(q.y);           // stretched diamond
  float edge = smoothstep(0.08, 0.0, abs(d - 0.62));
  float core = smoothstep(0.14, 0.0, d) * 0.6 + bar * 0.9;
  float flare = smoothstep(0.04, 0.0, abs(p.y)) * (1.0 - abs(p.x)) + smoothstep(0.04, 0.0, abs(p.x)) * (1.0 - abs(p.y)) * 0.6;
  float halo = exp(-dot(p, p) * 5.0) * 0.5;
  vec3 col = vCol * (edge + halo + flare * 0.8) + vec3(1.0) * core;
  o = vec4(col * vG, 1.0);
}`;


function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  const loc = new Map<string, WebGLUniformLocation | null>();
  return {
    p,
    u(name: string) {
      if (!loc.has(name)) loc.set(name, gl.getUniformLocation(p, name));
      return loc.get(name)!;
    },
  };
}
type Prog = ReturnType<typeof compile>;

function perspective(fovDeg: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  const nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

export function createTunnel(host: HTMLElement, labels: HTMLElement, initial: Tier, frozen: boolean): Tunnel {
  const canvas = document.createElement('canvas');
  canvas.className = 'cm-canvas';
  host.prepend(canvas);
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: frozen, powerPreference: 'high-performance' });
  if (!gl) throw new Error('webgl2 unavailable');

  const ringP = compile(gl, RING_VS, LINE_FS);
  const dustP = compile(gl, DUST_VS, LINE_FS);
  const pktP = compile(gl, PKT_VS, PKT_FS);

  let tier = initial;
  let cfg = TUNNEL_TIERS[tier];
  let N = cfg.rings;
  let S = cfg.segs;
  let len = N * SP;
  let calls = 0;

  // ---- Geometry -------------------------------------------------------------------
  const vaos: Record<string, { vao: WebGLVertexArrayObject; count: number; indexed: boolean; bufs: WebGLBuffer[] }> = {};
  /** Attributes listed consecutively with the same array share one (interleaved) buffer via stride/offset. */
  function vao(name: string, attrs: [WebGLProgram, string, number, Float32Array, number?, number?][], index?: Uint16Array | Uint32Array) {
    if (vaos[name]) {
      vaos[name].bufs.forEach((b) => gl!.deleteBuffer(b));
      gl!.deleteVertexArray(vaos[name].vao);
    }
    const v = gl!.createVertexArray()!;
    gl!.bindVertexArray(v);
    const bufs: WebGLBuffer[] = [];
    let count = 0;
    let prev: Float32Array | null = null;
    for (const [prog, attr, size, data, stride = 0, offset = 0] of attrs) {
      if (data !== prev) {
        const b = gl!.createBuffer()!;
        bufs.push(b);
        gl!.bindBuffer(gl!.ARRAY_BUFFER, b);
        gl!.bufferData(gl!.ARRAY_BUFFER, data, name === 'pkt' ? gl!.DYNAMIC_DRAW : gl!.STATIC_DRAW);
        prev = data;
      }
      const loc = gl!.getAttribLocation(prog, attr);
      gl!.enableVertexAttribArray(loc);
      gl!.vertexAttribPointer(loc, size, gl!.FLOAT, false, stride, offset);
      count = data.length / (stride ? stride / 4 : size);
    }
    if (index) {
      const b = gl!.createBuffer()!;
      bufs.push(b);
      gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, b);
      gl!.bufferData(gl!.ELEMENT_ARRAY_BUFFER, index, gl!.STATIC_DRAW);
      count = index.length;
    }
    gl!.bindVertexArray(null);
    vaos[name] = { vao: v, count, indexed: !!index, bufs };
    return bufs;
  }

  let pktBufs: WebGLBuffer[] = [];
  let pktCap = 0;
  function build() {
    // Ring outlines: N*S vertices, LINES between neighbours around each ring.
    const rv = new Float32Array(N * S * 3);
    const ri = new Uint32Array(N * S * 2);
    for (let s = 0, o = 0, j = 0; s < N; s++)
      for (let g = 0; g < S; g++, o += 3, j += 2) {
        rv[o] = s;
        rv[o + 1] = g;
        ri[j] = s * S + g;
        ri[j + 1] = s * S + ((g + 1) % S);
      }
    vao('ring', [[ringP.p, 'aV', 3, rv]], ri);
    // Spokes: a radial hair at every other segment.
    const sv: number[] = [];
    if (cfg.spokes) for (let s = 0; s < N; s++) for (let g = 0; g < S; g += 2) sv.push(s, g, 0, s, g, 1);
    vao('spoke', [[ringP.p, 'aV', 3, new Float32Array(sv.length ? sv : [0, 0, 0])]]);
    vaos.spoke.count = sv.length / 3;
    // Dust: pairs of vertices (head, tail).
    const dv = new Float32Array(cfg.dust * 8);
    for (let i = 0; i < cfg.dust; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = R0 * (0.25 + Math.pow(Math.random(), 0.6) * 1.9);
      const z = Math.random();
      dv.set([a, r, z, 0, a, r, z, 1], i * 8);
    }
    vao('dust', [[dustP.p, 'aD', 4, dv]]);
  }

  // ---- Spectrum history texture (RGBA8: amp, speaker, static, -) -------------------
  const tex = gl.createTexture()!;
  let rows = new Uint8Array(N * BANDS * 4);
  function allocTex() {
    rows = new Uint8Array(N * BANDS * 4);
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, BANDS, N, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, rows);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
  }
  const rowBuf = new Uint8Array(BANDS * 4);
  function writeRow(k: number, row: Uint8Array, speaker: number, noisy: boolean, upload = true) {
    const r = ((k % N) + N) % N;
    for (let b = 0; b < BANDS; b++) {
      rowBuf[b * 4] = row[b];
      rowBuf[b * 4 + 1] = speaker * 255;
      rowBuf[b * 4 + 2] = noisy ? 255 : 0;
      rowBuf[b * 4 + 3] = 255;
    }
    rows.set(rowBuf, r * BANDS * 4);
    if (upload) {
      gl!.bindTexture(gl!.TEXTURE_2D, tex);
      gl!.texSubImage2D(gl!.TEXTURE_2D, 0, 0, r, BANDS, 1, gl!.RGBA, gl!.UNSIGNED_BYTE, rowBuf);
    }
  }
  function uploadAll() {
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    gl!.texSubImage2D(gl!.TEXTURE_2D, 0, 0, 0, BANDS, N, gl!.RGBA, gl!.UNSIGNED_BYTE, rows);
  }

  // ---- Size ------------------------------------------------------------------------
  let W = 1, H = 1, proj = perspective(FOV, 1, 0.1, 200), pxScale = 1;
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, cfg.dpr);
    const r = host.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width * dpr));
    H = Math.max(1, Math.round(r.height * dpr));
    canvas.width = W;
    canvas.height = H;
    const aspect = W / H;
    // Portrait screens: widen the vertical FOV so the tunnel still fills the width.
    proj = perspective(aspect < 1 ? FOV + 18 : FOV, aspect, 0.1, 200);
    pxScale = H * 0.42;
  }

  // ---- State -----------------------------------------------------------------------
  let scroll = N; // absolute ring index nearest the camera
  let time = 0;
  let roll = 0;
  let vel = 0;
  let warpFrom = 0, warpTo = 0, warpU = 1;
  let lastFloor = Math.floor(scroll);
  const labelEls = new Map<number, HTMLElement>();

  function setCommon(p: Prog, tint: number) {
    gl!.useProgram(p.p);
    gl!.uniformMatrix4fv(p.u('uProj'), false, proj);
    gl!.uniform1f(p.u('uRoll'), roll);
    gl!.uniform1f(p.u('uScroll'), scroll);
    gl!.uniform1f(p.u('uN'), N);
    gl!.uniform1f(p.u('uLen'), len);
    gl!.uniform1f(p.u('uTime'), time);
    gl!.uniform1f(p.u('uTint'), tint);
    gl!.uniform3fv(p.u('uColA'), AMBER);
    gl!.uniform3fv(p.u('uColB'), CYAN);
  }

  function draw(name: string, mode: number) {
    const v = vaos[name];
    if (!v || !v.count) return;
    gl!.bindVertexArray(v.vao);
    if (v.indexed) gl!.drawElements(mode, v.count, gl!.UNSIGNED_INT, 0);
    else gl!.drawArrays(mode, 0, v.count);
    calls++;
  }

  function placeLabels(list: { n: number; x: number; y: number; z: number; text: string; a: number }[]) {
    const seen = new Set<number>();
    const c = Math.cos(roll), s = Math.sin(roll);
    for (const l of list) {
      seen.add(l.n);
      let el = labelEls.get(l.n);
      if (!el) {
        el = document.createElement('div');
        el.className = 'cm-pkt-label';
        labels.append(el);
        labelEls.set(l.n, el);
      }
      if (el.textContent !== l.text) el.textContent = l.text;
      const x = l.x * c - l.y * s, y = l.x * s + l.y * c, z = -l.z;
      const cx = proj[0] * x, cy = proj[5] * y, cw = -z;
      if (cw <= 0.2) {
        el.style.opacity = '0';
        continue;
      }
      const sx = ((cx / cw) * 0.5 + 0.5) * host.clientWidth;
      const sy = (0.5 - (cy / cw) * 0.5) * host.clientHeight;
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
      el.style.opacity = l.a.toFixed(2);
    }
    for (const [n, el] of labelEls) if (!seen.has(n)) el.style.opacity = '0';
  }

  let pktData = new Float32Array(0);
  let pktGlow = new Float32Array(0);
  let pktWave = new Float32Array(0);

  function frame(dt: number, f: FrameInput) {
    calls = 0;
    time += dt;
    // Scroll: steady flow plus the warp offset.
    let warpOffset = 0;
    if (warpU < 1) {
      if (!frozen) warpU = Math.min(1, warpU + dt / WARP_SECONDS);
      const e = warpU < 0.5 ? 4 * warpU ** 3 : 1 - (-2 * warpU + 2) ** 3 / 2;
      warpOffset = warpFrom + (warpTo - warpFrom) * e;
      if (warpU >= 1) {
        warpFrom = warpTo = 0;
      }
    }
    const before = scroll;
    base += f.rate * dt;
    scroll = base + warpOffset;
    vel = dt > 0 ? (scroll - before) / dt : f.rate;
    if (frozen && warpU < 1) vel = (warpTo > 0 ? 1 : -1) * 90;
    const fl = Math.floor(scroll);
    if (fl > lastFloor) {
      for (let k = Math.max(lastFloor + 1, fl - N + 1); k <= fl; k++) writeRow(k + N - 1, f.row, f.speaker, f.noisy || warpU < 1);
    } else if (fl < lastFloor) {
      for (let k = Math.max(fl, lastFloor - N); k < lastFloor; k++) writeRow(k, f.row, f.speaker, true);
    }
    lastFloor = fl;
    roll = Math.sin(time * 0.13) * 0.12 + Math.sin(time * 0.041) * 0.2;

    // ---- render
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.viewport(0, 0, W, H);
    const tintCol = [AMBER, CYAN].map((c) => c.map((v) => v * 0.025));
    const bg = tintCol[0].map((v, i) => v * (1 - f.tint) + tintCol[1][i] * f.tint);
    // The lock-on flash: a brief wash of the speaker's colour behind the rings.
    const fc = f.flashSpeaker ? CYAN : AMBER;
    const fl2 = f.flash * 0.12;
    gl!.clearColor(0.008 + bg[0] + fc[0] * fl2, 0.01 + bg[1] + fc[1] * fl2, 0.016 + bg[2] + fc[2] * fl2, 1);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    gl!.enable(gl!.BLEND);
    gl!.blendFunc(gl!.ONE, gl!.ONE);

    setCommon(ringP, f.tint);
    gl!.activeTexture(gl!.TEXTURE0);
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    gl!.uniform1i(ringP.u('uSpec'), 0);
    gl!.uniform1f(ringP.u('uS'), S);
    gl!.uniform1f(ringP.u('uSpoke'), 0);
    draw('ring', gl!.LINES);
    if (cfg.spokes) {
      gl!.uniform1f(ringP.u('uSpoke'), 1);
      draw('spoke', gl!.LINES);
    }

    setCommon(dustP, f.tint);
    gl!.uniform1f(dustP.u('uVel'), vel);
    draw('dust', gl!.LINES);

    // Packets: ride toward the camera as their timestamp approaches.
    const vis: { n: number; x: number; y: number; z: number; text: string; a: number }[] = [];
    const list = f.packets;
    if (pktCap < list.length) {
      pktCap = list.length;
      pktData = new Float32Array(pktCap * 4);
      pktGlow = new Float32Array(pktCap);
      pktWave = new Float32Array(pktCap * SHAPE);
      pktBufs = vao('pkt', [
        [pktP.p, 'aP', 4, pktData],
        [pktP.p, 'aG', 1, pktGlow],
        [pktP.p, 'aW0', 4, pktWave, SHAPE * 4, 0],
        [pktP.p, 'aW1', 4, pktWave, SHAPE * 4, 16],
      ]);
    }
    let count = 0;
    const cNow = pathAt(scroll + 2);
    const rateNow = Math.max(4, f.rate);
    list.forEach((p, i) => {
      if (p.dt < -0.05) return;
      const far = len * 0.97;
      let depth = p.dt * rateNow * SP + 0.3;
      let glow = 1;
      if (depth > far) {
        // Not yet in range: queue at the vanishing point, faint.
        depth = far + (i % 4) * 0.2;
        glow = 0.45;
      }
      const k = scroll + depth / SP;
      const c = pathAt(k);
      const near = Math.min(1, depth / 8);
      const a = p.n * 2.399 + time * 0.25;
      const r = R0 * 0.42 * near;
      const x = c[0] - cNow[0] + Math.cos(a) * r;
      const y = c[1] - cNow[1] + Math.sin(a) * r;
      pktData.set([x, y, depth, p.speaker], count * 4);
      pktGlow[count] = glow;
      pktWave.set(p.shape, count * SHAPE);
      count++;
      if (depth < far && depth > 1.2) vis.push({ n: p.n, x, y, z: depth, text: p.label, a: Math.min(1, (far - depth) / 6) * Math.min(1, (depth - 1.2) / 2) });
    });
    if (count) {
      gl!.bindBuffer(gl!.ARRAY_BUFFER, pktBufs[0]);
      gl!.bufferSubData(gl!.ARRAY_BUFFER, 0, pktData.subarray(0, count * 4));
      gl!.bindBuffer(gl!.ARRAY_BUFFER, pktBufs[1]);
      gl!.bufferSubData(gl!.ARRAY_BUFFER, 0, pktGlow.subarray(0, count));
      gl!.bindBuffer(gl!.ARRAY_BUFFER, pktBufs[2]);
      gl!.bufferSubData(gl!.ARRAY_BUFFER, 0, pktWave.subarray(0, count * SHAPE));
      setCommon(pktP, f.tint);
      gl!.uniform1f(pktP.u('uScale'), pxScale);
      gl!.bindVertexArray(vaos.pkt.vao);
      gl!.drawArrays(gl!.POINTS, 0, count);
      calls++;
    }
    placeLabels(vis);

    gl!.bindVertexArray(null);
  }

  let base = scroll;

  function fill(rate: number, fn: (age: number, row: Uint8Array) => { speaker: number; noisy: boolean }) {
    const fl = Math.floor(scroll);
    const row = new Uint8Array(BANDS);
    for (let s = 0; s < N; s++) {
      // Slot s (from the camera) was born at the far end (N - 1 - s) rings ago.
      const age = (N - 1 - s + (scroll - fl)) / Math.max(1, rate);
      const r = fn(age, row);
      writeRow(fl + s, row, r.speaker, r.noisy, false);
    }
    uploadAll();
  }

  function warp(dir: 1 | -1, u?: number) {
    warpFrom = 0;
    warpTo = dir * WARP_RINGS;
    warpU = u ?? 0;
    // Rebase so the offset starts from zero wherever we are.
    base = scroll;
  }

  function setTier(t: Tier) {
    if (t === tier) return;
    tier = t;
    cfg = TUNNEL_TIERS[t];
    N = cfg.rings;
    S = cfg.segs;
    len = N * SP;
    allocTex();
    build();
    resize();
    lastFloor = Math.floor(scroll);
  }

  allocTex();
  build();
  resize();

  return {
    frame,
    fill,
    warp,
    setTier,
    resize,
    drawCalls: () => calls,
    destroy() {
      canvas.remove();
      labels.textContent = '';
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
