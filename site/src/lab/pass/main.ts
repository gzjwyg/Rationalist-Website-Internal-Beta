// /lab/pass/ — 研究员通行证: wires the reader's progression, the WebGL card (or the CSS fallback),
// the upgrade ceremony, HUD, guide, sound, share image, ?stats=1 and the deterministic ?shot= states.

import { RULES } from '../../lib/progression.ts';
import { SIGN_IN } from '../../config.ts';
import { localStatus, status } from '../../scripts/progress.ts';
import { load as labLoad, save as labSave } from '../store.ts';
import { hasWebGL2, pickTier, TIERS } from '../tier.ts';
import type { Tier } from '../types.ts';
import { coach, mountHelp, targetChip } from '../ui/coach.ts';
import { startArrival } from '../warp-arrive.ts';
import { createCard, type CardView, type Pose } from './card.ts';
import type { PassContent } from './data.ts';
import { atLevel, demoRecord, readRecord, type PassRecord } from './record.ts';
import * as sfx from './sfx.ts';
import { accentHex, composeShare, flatCard, MATERIAL_ACCENT, MATERIAL_INDEX, shareRecord, SHARE_H, SHARE_W } from './share.ts';
import { createStatic, type StaticCard } from './static2d.ts';
import { drawBack, drawFront, nextNeeds } from './textures.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const frozen = !!shot;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const arrival = startArrival({ label: '研究员通行证 · PASS', reduced, colors: ['#f4f1ea', '#bfe9ff', '#9d8cff', '#ffc45e'] });
const content = JSON.parse($('pf-data').textContent!) as PassContent;

// ?tier=0..4 forces a level (review shots); ?tier=low|medium|high forces the quality tier.
const tierParam = params.get('tier') ?? '';
const forcedLevel = /^[0-4]$/.test(tierParam) ? Number(tierParam) : null;
const upgradeShot = shot === 'upgrade' ? { from: Number(params.get('from') ?? 1), to: Number(params.get('to') ?? 2) } : null;
const demoLevel = upgradeShot?.to ?? forcedLevel ?? (params.has('demo') ? 2 : null);
const live = demoLevel === null && shot !== 'empty';

let record: PassRecord =
  demoLevel !== null ? demoRecord(content, demoLevel) : readRecord(content, localStatus(), { fixed: frozen, forceEmpty: shot === 'empty' });

// ---- choose a view ------------------------------------------------------------------
const useStatic = params.has('static') || shot === 'static' || reduced || !hasWebGL2();
const forced = (TIERS as readonly string[]).includes(tierParam) ? (tierParam as Tier) : null;
let tier: Tier = forced ?? (frozen ? 'low' : pickTier());

let gl: CardView | null = null;
let flat: StaticCard | null = null;

function useFlat(still: boolean) {
  document.body.classList.add('is-static');
  $('pf-static').hidden = false;
  flat = createStatic($('pf-static'), { still });
}
if (useStatic) useFlat(reduced || frozen);
else {
  try {
    gl = createCard($<HTMLCanvasElement>('pf-canvas'), tier);
  } catch {
    useFlat(frozen);
  }
}

// ---- show a record ------------------------------------------------------------------
function show(r: PassRecord) {
  record = r;
  const acc = MATERIAL_ACCENT[r.material];
  document.documentElement.style.setProperty('--accent', accentHex(r.material));
  document.body.dataset.level = String(r.level.level);
  document.body.dataset.material = r.material;
  document.body.classList.toggle('is-empty', r.empty);
  $('pf-demo').hidden = !r.demo;
  $('pf-empty').hidden = !r.empty;
  $('pf-tier').textContent = `L${r.level.level} · ${r.level.zh}`;
  $('pf-mat').textContent = RULES.materials[r.material].zh;
  const needs = nextNeeds(r);
  $('pf-xp').innerHTML =
    `<b>L${r.level.level} ${r.level.zh}</b> · <b>${r.xp}</b>${r.next ? ` / ${r.next.level.xp}` : ''} 经验` +
    (r.next ? ` · 升到 L${r.next.level.level}：${needs.join('，')}` : ' · 已到最高等级');
  const acct = $('pf-acct');
  if (!SIGN_IN) acct.textContent = '本机记录';
  else if (r.name) {
    acct.innerHTML = '<span class="ui-readout">账号 · <b></b></span>';
    acct.querySelector('b')!.textContent = r.name;
  } else acct.innerHTML = '<span class="ui-readout">本机记录 · </span><a class="ui-link" href="/me/">登录后保存到账号</a>';
  const front = drawFront(r), back = drawBack(r);
  if (gl) gl.setFaces(front, back, acc, MATERIAL_INDEX[r.material]);
  else flat!.setFaces(front, back);
}
show(record);

const side = () => (gl ? gl.side() : flat!.side());
const syncSide = () => {
  document.body.dataset.side = side();
  $('pf-flip').querySelector('span')!.textContent = side() === 'front' ? '看背面' : '看正面';
};

function doFlip() {
  sfx.whoosh();
  if (gl) gl.flip();
  else flat!.flip();
  syncSide();
}

// ---- HUD callouts projected from the card -------------------------------------------
const callouts = [...document.querySelectorAll<HTMLElement>('[data-anchor]')];
function placeCallouts() {
  if (!gl) return;
  for (const el of callouts) {
    const [u, v] = el.dataset.anchor!.split(',').map(Number);
    const p = gl.anchor(u, v);
    el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
  }
}

/** The card's screen quad (for hit tests and the guide). */
function cardQuad() {
  return [gl!.anchor(0, 0), gl!.anchor(1, 0), gl!.anchor(1, 1), gl!.anchor(0, 1)];
}
function overCard(x: number, y: number) {
  const q = cardQuad();
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const c = Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x));
    if (c && sign && c !== sign) return false;
    sign ||= c;
  }
  return true;
}

// ---- stats overlay + auto tier --------------------------------------------------------
const statsEl = params.has('stats') ? $('pf-stats') : null;
if (statsEl) statsEl.hidden = false;
const times: number[] = [];
let statT = 0, slowFor = 0;

if (gl) {
  gl.onFrame = (dt, info) => {
    placeCallouts();
    sfx.motion(info.speed);
    times.push(dt * 1000);
    if (times.length > 120) times.shift();
    statT += dt;
    if (statT < 0.5) return;
    statT = 0;
    const sorted = [...times].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const avg = times.reduce((s, v) => s + v, 0) / times.length;
    if (statsEl) statsEl.textContent = `FPS ${(1000 / avg).toFixed(0)}  p95 ${p95.toFixed(1)}ms  TIER ${tier}  CALLS ${info.calls}`;
    // Drop a tier after ~3 s of slow frames (not when forced by ?tier=).
    slowFor = p95 > 40 ? slowFor + 0.5 : 0;
    if (!forced && slowFor >= 3 && tier !== 'low') {
      tier = TIERS[TIERS.indexOf(tier) + 1];
      gl!.setTier(tier);
      slowFor = 0;
    }
  };
}

// ---- input --------------------------------------------------------------------------
let firstGesture = true;
async function gesture() {
  if (!firstGesture) return;
  firstGesture = false;
  if (!sfx.isMuted()) sfx.unlock();
  // iOS asks for motion permission inside a user gesture.
  const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
  if (gl && DOE?.requestPermission) {
    try {
      if ((await DOE.requestPermission()) === 'granted') listenTilt();
    } catch {
      /* declined: touch drag still tilts */
    }
  } else if (gl && matchMedia('(pointer: coarse)').matches) listenTilt();
}

let tilting = false;
function listenTilt() {
  addEventListener('deviceorientation', (e) => {
    if (e.beta === null || e.gamma === null) return;
    if (!tilting) setHint(true);
    tilting = true;
    const x = Math.max(-1, Math.min(1, e.gamma / 30));
    const y = Math.max(-1, Math.min(1, (45 - e.beta) / 30));
    gl!.setPointer({ x, y });
  });
}

if (gl && !frozen) {
  const cv = $('pf-canvas');
  let down: { x: number; y: number } | null = null;
  const toPointer = (e: PointerEvent) => ({ x: (e.clientX / innerWidth) * 2 - 1, y: 1 - (e.clientY / innerHeight) * 2 });
  const chip = targetChip();
  addEventListener('pointermove', (e) => {
    const over = e.target === cv && overCard(e.clientX, e.clientY);
    cv.style.cursor = over ? 'pointer' : 'default';
    if (over && e.pointerType === 'mouse') chip.show(side() === 'front' ? '翻面 · 查看研究记录' : '翻面 · 回到正面', e.clientX + 14, e.clientY + 18);
    else chip.hide();
    if (tilting) return;
    if (e.pointerType === 'mouse' || down) gl!.setPointer(toPointer(e));
  });
  document.addEventListener('pointerleave', () => !tilting && gl!.setPointer(null));
  cv.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY };
    void gesture();
  });
  cv.addEventListener('pointerup', (e) => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10 && overCard(e.clientX, e.clientY)) doFlip();
    down = null;
    if (e.pointerType !== 'mouse' && !tilting) gl!.setPointer(null);
  });
  cv.addEventListener('pointercancel', () => (down = null));
  cv.setAttribute('role', 'button');
  cv.setAttribute('aria-label', '翻转通行证');
}
if (flat) document.querySelector('.pf-card')?.addEventListener('click', () => {
  void gesture();
  sfx.whoosh();
  syncSide();
});

addEventListener('keydown', (e) => {
  if ((e.key === 'f' || e.key === 'F') && !(e.target as HTMLElement).closest('input, textarea')) doFlip();
});
$('pf-flip').addEventListener('click', () => {
  void gesture();
  doFlip();
});

// Sound toggle: off until a gesture, then follows the shared mute preference.
const soundBtn = $('pf-sound');
const syncSound = () => {
  const on = !sfx.isMuted() && !firstGesture;
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.querySelector('b')!.textContent = on ? '开' : '关';
};
soundBtn.addEventListener('click', () => {
  if (firstGesture) {
    firstGesture = false;
    sfx.setMuted(false);
    sfx.unlock();
  } else {
    sfx.setMuted(!sfx.isMuted());
    if (!sfx.isMuted()) sfx.unlock();
  }
  syncSound();
});
document.addEventListener('pointerdown', () => setTimeout(syncSound, 0), { once: true });

document.addEventListener('visibilitychange', () => gl?.pause(document.hidden));

// ---- gesture row ---------------------------------------------------------------------
const touch = matchMedia('(pointer: coarse)').matches;
function setHint(gyro = false) {
  const items = !gl
    ? ['<span>点击卡片 翻面</span>']
    : touch
      ? [gyro ? '<span>倾斜手机 看反光</span>' : '<span>拖动 倾斜卡片</span>', '<span>轻触卡片 翻面</span>']
      : ['<span>移动光标 倾斜卡片</span>', '<span>点击卡片 翻面</span>', '<span><kbd>F</kbd> 翻面</span>'];
  $('pf-hint').innerHTML = items.join('');
}
setHint();

// ---- share image ---------------------------------------------------------------------
const SHARE_POSE: Pose = { rx: -0.16, ry: 0.42, light: [-3.2, 2.6, 6] };
let shareUrl: string | null = null;

async function makeShare(): Promise<HTMLCanvasElement> {
  const pr = shareRecord(record);
  const f = drawFront(pr);
  let still: HTMLCanvasElement;
  if (gl) {
    const mat = MATERIAL_INDEX[pr.material];
    gl.setFaces(f, drawBack(pr), MATERIAL_ACCENT[pr.material], mat);
    still = gl.still(900, 1140, SHARE_POSE);
    gl.setFaces(drawFront(record), drawBack(record), MATERIAL_ACCENT[record.material], mat);
  } else still = flatCard(f, pr.material);
  return composeShare(still, pr);
}

async function openShare() {
  void gesture();
  const dlg = $<HTMLDialogElement>('pf-share');
  const img = $<HTMLImageElement>('pf-share-img');
  const btn = $<HTMLButtonElement>('pf-share-btn');
  btn.textContent = '生成中…';
  const c = await makeShare();
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  if (shareUrl) URL.revokeObjectURL(shareUrl);
  shareUrl = blob ? URL.createObjectURL(blob) : c.toDataURL('image/png');
  const loaded = new Promise((res) => (img.onload = res));
  img.src = shareUrl;
  img.width = SHARE_W;
  img.height = SHARE_H;
  const dl = $<HTMLAnchorElement>('pf-share-dl');
  dl.href = shareUrl;
  dl.download = `rat-webs-pass-L${record.level.level}.png`;
  btn.textContent = '生成分享图';
  if (!dlg.open) dlg.showModal();
  sfx.chime();
  await loaded;
}
$('pf-share-btn').addEventListener('click', () => void openShare());
$('pf-share-close').addEventListener('click', () => $<HTMLDialogElement>('pf-share').close());

// ---- upgrade ceremony ------------------------------------------------------------------
const CEREMONY = 2.6; // seconds of the material sweep; the stamp lands at 60%

function stamp(from: number, to: number, still: boolean) {
  const el = $('pf-stamp');
  $('pf-stamp-lv').textContent = `L${from} → L${to}`;
  const m = RULES.materials[record.material];
  $('pf-stamp-mat').textContent = `${record.level.zh} · ${m.zh} ${m.en}`;
  el.hidden = false;
  el.classList.toggle('is-still', still);
}

function ceremony(from: number, to: number): Promise<void> {
  const old = { face: drawFront(atLevel(record, from)), mat: MATERIAL_INDEX[atLevel(record, from).material] };
  if (!gl) {
    stamp(from, to, false);
    sfx.swell(0.4);
    return new Promise((res) => setTimeout(() => ($('pf-stamp').hidden = true, res()), 3200));
  }
  if (side() === 'back') doFlip();
  gl.setUpgrade(old, 0);
  sfx.swell(CEREMONY * 0.6);
  setTimeout(() => stamp(from, to, false), CEREMONY * 600 - 250);
  const t0 = performance.now();
  return new Promise((res) => {
    const tick = (now: number) => {
      const u = Math.min(1, (now - t0) / (CEREMONY * 1000));
      gl!.setUpgrade(null, u * u * (3 - 2 * u));
      if (u < 1) requestAnimationFrame(tick);
      else setTimeout(() => ($('pf-stamp').hidden = true, res()), 2400);
    };
    requestAnimationFrame(tick);
  });
}

/** The level this page last showed (lab storage); a higher level now plays the ceremony once. */
function checkUpgrade(level: number): [number, number] | null {
  const seen = labLoad('pass-level');
  labSave('pass-level', String(level));
  return seen !== null && level > Number(seen) ? [Number(seen), level] : null;
}

// ---- guide ------------------------------------------------------------------------------
const guide = coach('pass', [
  {
    target: () => {
      if (!gl) {
        const r = document.querySelector('.pf-card')?.getBoundingClientRect();
        return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
      }
      const q = cardQuad();
      const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    },
    title: '你的通行证',
    body: `等级、经验和材质都来自你在本站真实做过的事：${SIGN_IN ? '每升一级换一种材质，从再生纸到黑曜石。' : '积累经验，通行证会从再生纸升级为磨砂聚合物。'}${touch ? '拖动或倾斜手机' : '移动光标'}看它的反光。`,
  },
  { target: '#pf-flip', title: '翻面', body: '点卡片或这个按钮。背面是经验明细、阅读与校准记录，以及升到下一级还差什么。' },
  { target: '#pf-share-btn', title: '生成分享图', body: '把这张通行证存成一张 1080×1440 的图片。之后去文库读完一篇文章就能拿到经验；右上角的 ? 会再次打开这份说明。' },
], { chrome: ['.pf-top', '.pf-mark', '.pf-tools', '.pf-deck', '.pf-callouts'], toggleIn: '.pf-tools' });
mountHelp(() => guide.start());

// ---- start / shots -------------------------------------------------------------------
syncSide();
syncSound();

const SHOTS: Record<string, Pose & { back?: boolean }> = {
  front: { rx: -0.08, ry: 0.2, light: [2.6, 3.2, 6] },
  'front-tilt': { rx: -0.3, ry: 0.6, light: [5.5, 3.2, 2] },
  back: { rx: -0.06, ry: -0.18, light: [-2, 3, 6], back: true },
  empty: { rx: -0.05, ry: -0.14, light: [-2, 3, 6], back: true },
  'mobile-front': { rx: -0.1, ry: 0.28, light: [3, 3, 6] },
  share: { rx: -0.08, ry: 0.2, light: [2.6, 3.2, 6] },
  static: { rx: 0, ry: 0, light: [2, 3, 6] },
  intro: { rx: -0.05, ry: 0.12, light: [2, 3, 6] },
  upgrade: { rx: -0.06, ry: 0.16, light: [2.2, 3.2, 6] },
};

async function runShot(name: string) {
  const pose = SHOTS[name] ?? SHOTS.front;
  if (gl) {
    const intro = params.has('intro') ? Number(params.get('intro')) : 1;
    gl.freeze({ ...pose, t: 2, intro });
    if (upgradeShot) {
      const o = atLevel(record, upgradeShot.from);
      gl.setUpgrade({ face: drawFront(o), mat: MATERIAL_INDEX[o.material] }, Number(params.get('u') ?? 0.5));
    }
    placeCallouts();
  } else flat!.setBack(!!pose.back);
  if (upgradeShot) stamp(upgradeShot.from, upgradeShot.to, true);
  document.body.dataset.side = pose.back ? 'back' : 'front';
  if (name === 'share') await openShare();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  document.body.dataset.ready = '1';
  if (params.get('coach') === '1') guide.maybeStart();
}

async function begin() {
  gl?.start();
  if (arrival) await arrival.play();
  // The intro scan takes ~2.6 s; the account's status (if any) arrives meanwhile.
  const [st] = await Promise.all([live ? status() : null, new Promise((r) => setTimeout(r, gl ? 2700 : 300))]);
  if (st) {
    const r = readRecord(content, st, { fixed: false });
    if (r.xp !== record.xp || r.level.level !== record.level.level || r.name !== record.name) show(r);
    const up = checkUpgrade(r.level.level);
    if (up) await ceremony(...up);
  }
  guide.maybeStart();
}

if (shot) void runShot(shot);
else {
  document.body.dataset.ready = '1';
  if (gl && !arrival) setTimeout(() => sfx.chime(), 1800);
  void begin();
}
