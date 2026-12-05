// /lab/lexicon/ entry: tier and fallback choice, the opening, camera glide and input, selection
// with the spec sheet, the correction overlay, search, sound and ?shot= freeze states.

import type { Tier } from '../types.ts';
import { hasWebGL2, pickTier, TIERS } from '../tier.ts';
import { load, save } from '../store.ts';
import { startArrival } from '../warp-arrive.ts';
import { coach, mountHelp } from '../ui/coach.ts';
import { DISTRICTS, KIND_LABEL, search, type Hit, type LexTerm } from './data.ts';
import { createPark, CYCLE, type Park, type Placed } from './park.ts';
import * as sfx from './sfx.ts';
import { pacer } from '../pace.ts';

const $ = (id: string) => document.getElementById(id)!;
const body = document.body;
const params = new URLSearchParams(location.search);
const shotRaw = params.get('shot');
const shot = shotRaw?.replace(/^mobile-/, '') ?? null;
const frozen = !!shotRaw;
const terms: LexTerm[] = JSON.parse($('lx-data').textContent!).terms;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const staticMode = params.has('static') || shot === 'static' || (!frozen && reduced) || !hasWebGL2();
const forcedTier = TIERS.includes(params.get('tier') as Tier) ? (params.get('tier') as Tier) : null;
const tier: Tier = forcedTier ?? (frozen ? 'medium' : pickTier());
const arrival = startArrival({ label: '词典 · LEXICON', reduced, colors: ['#ffffff', '#f1f1ee', '#c8c8c3', '#ff3b1f'] });

const TIER_OPTS = {
  medium: { layers: 12, shadow: 2048, dpr: 1.5, aa: true, particles: 3200, atlasScale: 1, march: true },
  low: { layers: 7, shadow: 1024, dpr: 1, aa: false, particles: 1600, atlasScale: 0.6, march: false },
} as const;

const DOMAIN_ZH = Object.fromEntries(DISTRICTS.map((d) => [d.key, `${d.zh} · ${d.en}`]));
const fmt = (v: number, w = 6) => (v < 0 ? '−' : '+') + Math.abs(v).toFixed(1).padStart(w - 1, '0');
const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const seg = (u: number, a: number, b: number) => Math.min(1, Math.max(0, (u - a) / (b - a)));
const isMobile = () => innerWidth < 760;

// ---- How to use the page: gesture row, first-visit guide, help ---------------------------
const touch = shotRaw?.startsWith('mobile-') || matchMedia('(pointer: coarse)').matches;
if (touch) $('lx-hint').innerHTML = '<span><b>拖动</b> 旋转</span><span><b>双指</b> 缩放</span><span><b>点按</b> 词碑 查看规格</span>';
// Screen circle of one slab near the middle of the view, for the guide; main() replaces it.
let exampleSlab: () => { x: number; y: number; r: number } | null = () => null;
const guide = coach('lexicon', [
  {
    title: '这是术语表的校准实验室',
    body: '白色场地上的每一块词碑是一个术语、人名或作品名，刻着我们采用的中文译法。',
  },
  {
    target: () => exampleSlab(),
    title: touch ? '点按一块词碑' : '点击一块词碑',
    body: touch
      ? '点按词碑打开规格卡：采用的译法、不采用的译法和说明。单指拖动旋转视角，双指缩放。'
      : '鼠标移上去会显示它的名字；点击打开规格卡：采用的译法、不采用的译法和说明。拖动旋转视角，滚轮缩放。',
  },
  {
    target: '#lx-search',
    title: '校准一个译法',
    body: '输入中文或英文，也可以输入一个你见过的“不采用”译法，看它被校准成哪个。按 / 键直接开始输入。',
  },
  {
    target: '#lx-districts',
    title: '按分区浏览',
    body: '点一个分区，镜头沿着场地飞过去。? 按钮会再次打开这份说明。',
  },
], { chrome: ['.lx-top', '.lx-counts', '.lx-districts', '.lx-read', '.lx-search', '.lx-tools', '.lx-hint', '.lx-ruler'], toggleIn: '#lx-tools' });
mountHelp(() => guide.start(), $('lx-tools'));

function showStatic() {
  body.classList.add('is-static');
  $('lx-index').hidden = false;
  body.dataset.ready = '1';
  void arrival?.play();
}

function main() {
  if (staticMode) return showStatic();
  const canvas = $('lx-canvas') as HTMLCanvasElement;
  let park: Park;
  try {
    park = createPark(canvas, terms, TIER_OPTS[tier]);
  } catch (e) {
    console.error(e);
    return showStatic();
  }
  const P = park;
  const { rig, dest } = P;
  const HOME = { ...rig };

  // ---- Sizing ------------------------------------------------------------------------
  const resize = () => {
    P.resize(innerWidth, innerHeight);
    layoutOffset();
  };
  function layoutOffset() {
    if (!P.selected) return P.setOffset(0, 0);
    if (isMobile()) P.setOffset(0, Math.round(innerHeight * 0.2));
    else P.setOffset(Math.round(Math.min(420, innerWidth * 0.32) / 2), 0);
  }
  addEventListener('resize', resize);

  // ---- Sound toggle ------------------------------------------------------------------
  const soundBtn = $('lx-sound');
  const paintSound = () => {
    soundBtn.querySelector('b')!.textContent = sfx.isMuted() ? '关' : '开';
    soundBtn.setAttribute('aria-pressed', String(!sfx.isMuted()));
  };
  paintSound();
  soundBtn.addEventListener('click', () => {
    sfx.unlock();
    sfx.setMuted(!sfx.isMuted());
    paintSound();
    sfx.click();
  });
  const gesture = () => sfx.unlock();
  addEventListener('pointerdown', gesture, { passive: true });
  addEventListener('keydown', gesture);

  // ---- Spec sheet --------------------------------------------------------------------
  const sheet = $('lx-sheet');
  function fillSheet(t: LexTerm) {
    $('lx-s-id').textContent = `T-${String(P.byId.get(t.id)!.index + 1).padStart(3, '0')} · ${t.id}`;
    $('lx-s-zh').textContent = t.zh;
    $('lx-s-en').textContent = t.en;
    $('lx-s-kind').textContent = `${KIND_LABEL[t.kind] ?? t.kind} · ${t.kind.toUpperCase()}`;
    $('lx-s-domain').textContent = DOMAIN_ZH[t.domain] ?? t.domain;
    const st = $('lx-s-status');
    st.textContent = t.status === 'approved' ? '● 已审定 APPROVED' : '○ 提议中 PROPOSED';
    st.className = t.status === 'approved' ? 'is-ok' : 'is-prop';
    const set = (wrap: string, el: string, v: string | Node[]) => {
      $(wrap).hidden = !v.length;
      const e = $(el);
      if (typeof v === 'string') e.textContent = v;
      else e.replaceChildren(...v);
    };
    set('lx-s-var-wrap', 'lx-s-var', t.zv.join(' / '));
    set('lx-s-avoid-wrap', 'lx-s-avoid', t.za.map((a) => Object.assign(document.createElement('s'), { textContent: a })));
    set('lx-s-note-wrap', 'lx-s-note', t.note);
    set(
      'lx-s-see-wrap',
      'lx-s-see',
      t.see.map((id) => {
        const o = P.byId.get(id)!.term;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ui-btn';
        b.innerHTML = `<b></b><span></span>`;
        b.querySelector('b')!.textContent = o.zh;
        b.querySelector('span')!.textContent = o.en;
        b.addEventListener('click', () => select(P.byId.get(id)!));
        return b;
      }),
    );
    ($('lx-s-go') as HTMLAnchorElement).href = `/glossary/#${t.id}`;
  }

  // ---- Selection and camera framing ----------------------------------------------------
  let corrStart: number | null = null;
  let lastPhase = '';
  let now = 0;
  let lastInput = -100;
  function frame(p: Placed) {
    const fov = (P.camera.fov * Math.PI) / 180;
    const aspect = innerWidth / innerHeight;
    const hfov = 2 * Math.atan(Math.tan(fov / 2) * aspect * (isMobile() ? 1 : 0.7));
    const half = p.width / 2 + 1.6 + (p.term.za.length ? 0.6 : 0);
    dest.tx = p.pos.x;
    dest.ty = P.plinthTop + p.size * 0.55;
    dest.tz = p.pos.z - P.depth * p.size * 0.5;
    dest.dist = Math.max(7.5, half / Math.tan(hfov / 2), (p.size * 2.6) / Math.tan(fov / 2));
    dest.yaw = p.yaw - 0.3;
    dest.pitch = 0.36;
  }
  function select(p: Placed | null, avoid: string | null = null, instant = false) {
    skipOpening();
    P.select(p, avoid);
    lastPhase = '';
    $('lx-verdict').hidden = true;
    $('lx-laser').replaceChildren();
    if (!p) {
      sheet.hidden = true;
      body.classList.remove('has-sel');
      layoutOffset();
      Object.assign(dest, { ty: HOME.ty, dist: HOME.dist, pitch: HOME.pitch, yaw: HOME.yaw });
      lastInput = now;
      return;
    }
    fillSheet(p.term);
    sheet.hidden = false;
    body.classList.add('has-sel');
    layoutOffset();
    frame(p);
    const travel = Math.hypot(rig.tx - dest.tx, rig.tz - dest.tz);
    corrStart = now + (instant ? 0 : Math.min(1.6, 0.6 + travel * 0.02));
    if (instant) Object.assign(rig, dest);
    else sfx.whirr(Math.min(1.8, 0.7 + travel * 0.02));
    if (!frozen) history.replaceState(null, '', `#${p.term.id}`);
  }
  $('lx-close').addEventListener('click', () => {
    sfx.click(0.8);
    select(null);
  });

  // ---- Correction overlay ----------------------------------------------------------------
  const laser = $('lx-laser');
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (text) e.textContent = text;
    return e;
  };
  /** Camera choreography for one correction cycle: push in while measuring, jolt on rejection,
   * settle back as the agreed term forms. */
  function cameraFx(c: { u: number } | null, time: number, dt: number) {
    const fx = P.fx;
    if (!c) {
      const k = dt ? 1 - Math.exp(-dt * 3) : 1;
      fx.dist += (1 - fx.dist) * k;
      fx.yaw -= fx.yaw * k;
      fx.pitch -= fx.pitch * k;
      fx.roll -= fx.roll * k;
      return;
    }
    const u = c.u;
    const push = ease(seg(u, 0.08, 0.42)) * (1 - ease(seg(u, 0.6, 0.96)));
    fx.dist = 1 - 0.16 * push;
    const r = seg(u, 0.42, 0.66);
    const decay = r > 0 && r < 1 ? (1 - r) * (1 - r) : 0;
    fx.roll = decay * (0.028 * Math.sin(Math.PI * Math.min(1, r * 3)) + 0.012 * Math.sin(time * 47));
    fx.yaw = decay * 0.014 * Math.sin(time * 53);
    fx.pitch = decay * 0.011 * Math.sin(time * 41 + 1);
  }
  function drawCorrection(time: number, dt = 0) {
    const p = P.selected;
    if (!p || corrStart === null || now < corrStart) return cameraFx(null, time, dt);
    const c = P.correction(now - corrStart, time);
    cameraFx(c, time, dt);
    const verdict = $('lx-verdict');
    if (!c) {
      laser.replaceChildren();
      if (P.forms.length && lastPhase !== 'done') {
        lastPhase = 'done';
        verdict.hidden = false;
        verdict.className = 'lx-verdict is-yes is-done';
        $('lx-v-no').textContent = P.forms.join(' / ');
        $('lx-v-yes').textContent = p.term.zh;
      }
      return;
    }
    const { u, form, ghost } = c;
    const phase = u < 0.12 ? 'in' : u < 0.42 ? 'scan' : u < 0.52 ? 'reject' : u < 0.7 ? 'shatter' : 'form';
    const key = `${c.k}:${phase}`;
    if (key !== lastPhase) {
      lastPhase = key;
      if (!frozen) {
        if (phase === 'in') sfx.click(0.7);
        if (phase === 'scan') sfx.laser();
        if (phase === 'reject') sfx.reject();
        if (phase === 'shatter') sfx.shatter();
        if (phase === 'form') setTimeout(() => sfx.confirm(), 500);
      }
    }
    verdict.hidden = u < 0.42;
    verdict.className = 'lx-verdict' + (u > 0.72 ? ' is-yes' : '');
    $('lx-v-no').textContent = form;
    $('lx-v-yes').textContent = p.term.zh;

    // Screen box of the ghost slab.
    const pts = [0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => P.project({ x: i ? ghost.max.x : ghost.min.x, y: j ? ghost.max.y : ghost.min.y, z: k ? ghost.max.z : ghost.min.z } as never))));
    const x0 = Math.min(...pts.map((q) => q.x)) - 10;
    const x1 = Math.max(...pts.map((q) => q.x)) + 10;
    const y0 = Math.min(...pts.map((q) => q.y)) - 10;
    const y1 = Math.max(...pts.map((q) => q.y)) + 10;
    const W = innerWidth;
    const kids: Element[] = [];
    const red = u < 0.7 ? 'r' : 'k';
    const L = 16;
    // Corner brackets.
    for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]])
      kids.push(el('path', { d: `M${x} ${y + dy * L}V${y}H${x + dx * L}`, class: `b ${red}` }));
    if (u >= 0.12 && u < 0.52) {
      const s = seg(u, 0.12, 0.42);
      const tri = s < 0.5 ? s * 2 : 2 - s * 2;
      const ly = y0 + (y1 - y0) * tri;
      const lx = x0 + (x1 - x0) * s;
      kids.push(el('line', { x1: 0, y1: ly, x2: W, y2: ly, class: 'laser' }));
      kids.push(el('line', { x1: lx, y1: y0 - 40, x2: lx, y2: y1 + 40, class: 'laser' }));
      kids.push(el('circle', { cx: lx, cy: ly, r: 4, class: 'dot' }));
      // Dimension lines with the slab's real size.
      kids.push(el('path', { d: `M${x0} ${y1 + 18}H${x1}M${x0} ${y1 + 12}v12M${x1} ${y1 + 12}v12`, class: 'dim' }));
      kids.push(el('text', { x: (x0 + x1) / 2, y: y1 + 36, class: 't mid' }, `W ${(ghost.max.x - ghost.min.x).toFixed(2)} · H ${(ghost.max.y - ghost.min.y).toFixed(2)}`));
      kids.push(el('text', { x: x0, y: y0 - 14, class: 't' }, u < 0.42 ? `比对 COMPARE · ${form} ≠ ${p.term.zh}` : '不符 MISMATCH ✕'));
    }
    if (u >= 0.42 && u < 0.6) {
      const a = seg(u, 0.42, 0.46);
      kids.push(el('path', { d: `M${x0} ${y0}L${x1} ${y1}M${x1} ${y0}L${x0} ${y1}`, class: 'x', style: `opacity:${a}` }));
    }
    if (u >= 0.52 && u < 0.97) kids.push(el('text', { x: x0, y: y0 - 14, class: `t ${red}` }, u < 0.75 ? '重组 RE-FORM' : `校准完成 CALIBRATED · ${p.term.zh}`));
    laser.replaceChildren(...kids);
  }

  // ---- Search ----------------------------------------------------------------------------
  const q = $('lx-q') as HTMLInputElement;
  const results = $('lx-results');
  let hits: Hit[] = [];
  function showHits(v: string) {
    hits = search(terms, v);
    results.replaceChildren(
      ...hits.map((h, i) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.className = h.avoid ? 'is-avoid' : '';
        b.innerHTML = `<b></b><span></span><em></em>`;
        b.querySelector('b')!.textContent = h.term.zh;
        b.querySelector('span')!.textContent = h.term.en;
        b.querySelector('em')!.textContent = h.avoid ? `不采用：${h.avoid}` : '';
        b.addEventListener('click', () => go(i));
        li.append(b);
        return li;
      }),
    );
    body.classList.toggle('has-hits', hits.length > 0);
  }
  function go(i = 0) {
    const h = hits[i];
    if (!h) return;
    sfx.click(1.2);
    select(P.byId.get(h.term.id)!, h.avoid);
    results.replaceChildren();
    body.classList.remove('has-hits');
    q.blur();
  }
  q.addEventListener('input', () => {
    sfx.click(1.6);
    showHits(q.value);
  });
  $('lx-search').addEventListener('submit', (e) => {
    e.preventDefault();
    showHits(q.value);
    go(0);
  });

  // ---- Pointer: drag to orbit, tap to select, wheel / pinch to zoom ------------------------
  const pointers = new Map<number, { x: number; y: number }>();
  let downAt = { x: 0, y: 0, t: 0 };
  let moved = 0;
  let pinch = 0;
  const hover = $('lx-hover');
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    downAt = { x: e.clientX, y: e.clientY, t: now };
    moved = 0;
    lastInput = now;
    skipOpening();
  });
  canvas.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      if (e.pointerType === 'mouse') hoverAt(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    lastInput = now;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) dest.dist = rig.dist = Math.min(60, Math.max(4, rig.dist * (pinch / d)));
      pinch = d;
      return;
    }
    rig.yaw -= dx * 0.005;
    rig.pitch = Math.min(1.25, Math.max(0.04, rig.pitch + dy * 0.004));
    dest.yaw = rig.yaw;
    dest.pitch = rig.pitch;
  });
  const up = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    if (moved < 8 && now - downAt.t < 0.6 && e.type === 'pointerup') {
      const p = P.pick((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      if (p && p !== P.selected) {
        sfx.click();
        select(p);
      } else if (!p && P.selected) {
        sfx.click(0.8);
        select(null);
      }
    }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => (hover.hidden = true));
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      lastInput = now;
      dest.dist = Math.min(60, Math.max(4, dest.dist * Math.exp(e.deltaY * 0.001)));
    },
    { passive: false },
  );
  function hoverAt(x: number, y: number) {
    const p = P.pick((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    hover.hidden = !p;
    canvas.style.cursor = p ? 'pointer' : '';
    if (!p) return;
    hover.style.transform = `translate(${x + 16}px, ${y + 14}px)`;
    hover.innerHTML = `<em>▸ 点击 查看规格</em><b></b><span></span><i></i>`;
    hover.querySelector('b')!.textContent = p.term.zh;
    hover.querySelector('span')!.textContent = p.term.en;
    hover.querySelector('i')!.textContent = `T-${String(p.index + 1).padStart(3, '0')} · X ${fmt(p.pos.x)} Z ${fmt(p.pos.z)}${p.term.za.length ? ` · 不采用 ${p.term.za.length}` : ''}`;
  }
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (P.selected) select(null);
      skipOpening();
    } else if (e.key === '/' && document.activeElement !== q) {
      e.preventDefault();
      q.focus();
    } else if (document.activeElement !== q) skipOpening();
  });

  // ---- Opening -----------------------------------------------------------------------------
  const returning = load('lexicon-seen') === '1';
  let openT0 = 0;
  let openDur = arrival || (frozen && shot !== 'opening') ? 0 : returning ? 1.6 : 3.2;
  const D0 = P.districts[0];
  const WIDE = { tx: D0.x0 + (D0.x1 - D0.x0) * 0.45, ty: 2.5, tz: -16, yaw: -0.1, pitch: 0.2, dist: 50 };
  const skip = $('lx-skip');
  skip.hidden = !openDur || frozen;
  skip.addEventListener('click', () => skipOpening());
  let openDone = !openDur;
  const wall = () => performance.now() / 1000;
  function skipOpening() {
    if (!openDone) openDur = Math.max(0.01, wall() - openT0);
  }
  function opening(u: number) {
    const white = 1 - seg(u, 0.2, 0.44);
    $('lx-white').style.opacity = String(white);
    body.style.setProperty('--hz-draw', String(ease(seg(u, 0.06, 0.32))));
    P.shared.uOpen.value = seg(u, 0.3, 0.94);
    const k = ease(seg(u, 0.25, 1));
    if (!P.selected) for (const key of ['tx', 'ty', 'tz', 'yaw', 'pitch', 'dist'] as const) rig[key] = dest[key] = WIDE[key] + (HOME[key] - WIDE[key]) * k;
    body.classList.toggle('hud-in', u > 0.62);
    body.classList.toggle('is-opening', u < 1);
  }

  // ---- District index ---------------------------------------------------------------------
  const dBtns = [...document.querySelectorAll<HTMLButtonElement>('#lx-districts button')];
  let litD = -1;
  function flyTo(i: number, instant = false) {
    const d = P.districts[i];
    if (!d) return;
    if (P.selected) select(null);
    skipOpening();
    const travel = Math.abs(rig.tx - d.x0);
    Object.assign(dest, HOME, { tx: d.x0 + Math.min(10, (d.x1 - d.x0) / 2) });
    lastInput = now;
    if (instant) Object.assign(rig, dest);
    else sfx.whirr(Math.min(1.8, 0.6 + travel * 0.015));
  }
  dBtns.forEach((b, i) =>
    b.addEventListener('click', () => {
      sfx.click(1.1);
      flyTo(i);
    }),
  );

  // ---- HUD readouts --------------------------------------------------------------------------
  const read = $('lx-read');
  const rt = $('lx-rt');
  const rl = $('lx-rl');
  const hz = $('lx-horizon');
  function hud() {
    const c = P.camera.position;
    const sel = P.selected;
    read.textContent =
      `CAM  X ${fmt(c.x)}  Y ${fmt(c.y)}  Z ${fmt(c.z)}\n` +
      `TGT  X ${fmt(rig.tx)}  Z ${fmt(rig.tz)}  R ${rig.dist.toFixed(1).padStart(5, '0')}\n` +
      `YAW ${((rig.yaw * 180) / Math.PI).toFixed(1).padStart(6)}°  PITCH ${((rig.pitch * 180) / Math.PI).toFixed(1).padStart(5)}°\n` +
      (sel ? `LOCK T-${String(sel.index + 1).padStart(3, '0')} ${sel.term.id}` : `SCAN D-${String(districtAt(rig.tx) + 1).padStart(2, '0')} ${DISTRICTS.find((d) => d.key === P.districts[districtAt(rig.tx)].key)!.en}`);
    rt.style.setProperty('--off', `${(-rig.tx * 40) % 200}px`);
    rl.style.setProperty('--off', `${(rig.tz * 40) % 200}px`);
    $('lx-rt-label').textContent = `X ${fmt(rig.tx)}`;
    $('lx-rl-label').textContent = `Z ${fmt(rig.tz)}`;
    hz.style.transform = `translateY(${P.horizonY().toFixed(1)}px)`;
    const di = districtAt(rig.tx);
    if (di !== litD) {
      litD = di;
      dBtns.forEach((b, i) => b.classList.toggle('is-on', i === di));
      if (isMobile()) dBtns[di]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  function districtAt(x: number) {
    let i = 0;
    P.districts.forEach((d, j) => {
      if (x >= d.x0 - 4) i = j;
    });
    return i;
  }

  // ---- Stats ---------------------------------------------------------------------------------
  const stats = params.get('stats') === '1' ? $('lx-stats') : null;
  if (stats) stats.hidden = false;
  const gaps: number[] = [];
  let lastStat = 0;

  // ---- Runtime tier drop: if p95 frame time stays high for ~2 s, step quality down -----------
  const DROPS = [
    { layers: 12, shadow: 2048, dpr: 1.5, march: true },
    { layers: 8, shadow: 1024, dpr: 1.25, march: false },
    { layers: 6, shadow: 1024, dpr: 1, march: false },
    { layers: 4, shadow: 0, dpr: 0.8, march: false },
  ];
  const base = TIER_OPTS[tier];
  let level = DROPS.findIndex((d) => d.layers < base.layers || d.dpr < base.dpr) - 1;
  if (level < -1) level = DROPS.length - 1;
  const recent: number[] = [];
  let hot = 0;
  let lastCheck = 0;
  let lastDrop = 0;
  /** Frame time in ms and wall-clock seconds (the sim clock is clamped, so it cannot be used). */
  function watchPerf(dtMs: number, t: number) {
    if (frozen || (forcedTier && !params.has('drop')) || !openDone) return;
    recent.push(dtMs);
    if (recent.length > 60) recent.shift();
    if (t - lastCheck < 0.5 || recent.length < 8) return;
    lastCheck = t;
    const s = [...recent].sort((a, b) => a - b);
    const p95 = s[Math.floor(s.length * 0.95)];
    hot = p95 > 34 ? hot + 1 : 0;
    if (hot >= 4 && t - lastDrop > 3 && level < DROPS.length - 1) {
      level++;
      P.setQuality(DROPS[level]);
      hot = 0;
      lastDrop = t;
      recent.length = 0;
    }
  }

  // ---- Loop ----------------------------------------------------------------------------------
  let glideDir = 1;
  let last = performance.now();
  let raf = 0;
  let lastDraw = 0;
  const minGap = tier === 'low' ? 1000 / 31 : 0;
  const pace = pacer(() => !openDone);
  function step(ms: number) {
    raf = requestAnimationFrame(step);
    if (minGap && ms - lastDraw < minGap) return;
    if (!pace(ms)) return;
    lastDraw = ms;
    const raw = ms - last;
    const dt = Math.min(0.1, raw / 1000);
    last = ms;
    now += dt;
    if (!openDone) {
      // The opening runs on the wall clock so a slow first frame cannot stretch it.
      const u = Math.min(1, (wall() - openT0) / openDur);
      opening(u);
      openDone = u >= 1;
      if (openDone) guide.maybeStart();
    } else {
      if (!P.selected && now - lastInput > 6) {
        dest.tx += glideDir * dt * 0.9;
        if (dest.tx > P.xMax) glideDir = -1;
        if (dest.tx < P.districts[0].x0) glideDir = 1;
        dest.tz += (HOME.tz - dest.tz) * dt * 0.3;
        dest.yaw += (HOME.yaw + 0.14 * Math.sin(now * 0.06) - dest.yaw) * dt * 0.3;
        dest.pitch += (HOME.pitch - dest.pitch) * dt * 0.3;
        dest.dist += (HOME.dist - dest.dist) * dt * 0.3;
      }
      const k = 1 - Math.exp(-dt * 2.4);
      for (const key of ['tx', 'ty', 'tz', 'yaw', 'pitch', 'dist'] as const) rig[key] += (dest[key] - rig[key]) * k;
    }
    drawCorrection(now, dt);
    P.render(now, dt);
    hud();
    watchPerf(raw, ms / 1000);
    if (stats) {
      gaps.push(raw);
      if (gaps.length > 120) gaps.shift();
      if (ms - lastStat > 500) {
        lastStat = ms;
        const s = [...gaps].sort((a, b) => a - b);
        const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
        stats.textContent = `FPS  ${(1000 / avg).toFixed(0).padStart(4)}\nP95  ${s[Math.floor(s.length * 0.95)].toFixed(1).padStart(4)} ms\nTIER ${tier.toUpperCase().padStart(6)}${level >= 0 ? ` ↓${level}` : ''}\nDRAW ${String(P.renderer.info.render.calls).padStart(4)}`;
      }
    }
  }

  resize();
  document.addEventListener('visibilitychange', () => {
    recent.length = 0;
    hot = 0;
    if (document.hidden) cancelAnimationFrame(raf);
    else if (!frozen) {
      last = performance.now();
      raf = requestAnimationFrame(step);
    }
  });

  if (frozen) return freeze();
  exampleSlab = () => {
    let best: { x: number; y: number; r: number } | null = null;
    let bd = Infinity;
    for (const p of P.placed) {
      const s = P.project(p.pos.clone().setY(p.size * 0.6));
      if (s.z > 1 || s.x < 60 || s.x > innerWidth - 60 || s.y < 120 || s.y > innerHeight - 160) continue;
      const d = Math.hypot(s.x - innerWidth * 0.45, s.y - innerHeight * 0.5);
      if (d < bd) {
        bd = d;
        best = { x: s.x, y: s.y, r: Math.max(40, p.size * 60) };
      }
    }
    return best;
  };
  if (!openDur) {
    opening(1);
    if (!frozen) setTimeout(() => guide.maybeStart(), arrival ? 1200 : 300);
  } else save('lexicon-seen', '1');
  openT0 = wall();
  // Deep links: /lab/lexicon/#term-id opens that term.
  const deep = P.byId.get(decodeURIComponent(location.hash.slice(1)));
  if (deep) setTimeout(() => select(deep), (openDur + 0.3) * 1000);
  raf = requestAnimationFrame(step);
  if (arrival) requestAnimationFrame(() => requestAnimationFrame(() => void arrival.play()));

  // ---- ?shot= freeze states ------------------------------------------------------------------
  function freeze() {
    body.classList.add('is-frozen');
    const u = Number(params.get('u') ?? 0.5);
    const id = params.get('id') ?? 'epistemic-rationality';
    const p = P.byId.get(id) ?? P.placed[0];
    now = 20;
    lastInput = now;
    openDone = true;
    if (shot === 'opening') {
      opening(u);
    } else {
      opening(1);
      if (shot === 'park') {
        Object.assign(rig, HOME, { tx: HOME.tx + 6 });
        Object.assign(dest, rig);
      } else if (shot === 'district') {
        flyTo(Number(params.get('d') ?? 2), true);
      } else if (shot === 'term') {
        select(p, null, true);
        corrStart = now - 99;
      } else if (shot === 'correct') {
        select(p, null, true);
        corrStart = now - u * CYCLE;
      } else if (shot === 'search') {
        q.value = params.get('q') ?? '知识理性';
        showHits(q.value);
        const h = hits[0];
        if (h) {
          select(P.byId.get(h.term.id)!, h.avoid, true);
          corrStart = now - 0.3 * CYCLE;
          showHits(q.value);
        }
      }
    }
    resize();
    if (P.selected) frame(P.selected), Object.assign(rig, dest);
    let n = 0;
    const draw = () => {
      drawCorrection(now);
      P.render(now);
      hud();
      if (++n < 3) requestAnimationFrame(draw);
      else {
        (window as unknown as { lxOverlaps: () => unknown }).lxOverlaps = () => P.overlaps();
        const hp = P.byId.get(params.get('hover') ?? '');
        if (hp) {
          const s = P.project(hp.pos.clone().setY(hp.size * 0.5));
          hoverAt(s.x, s.y);
        }
        guide.maybeStart();
        body.dataset.ready = '1';
      }
    };
    requestAnimationFrame(draw);
  }
}

main();
