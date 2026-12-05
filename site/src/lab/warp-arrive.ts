// Arrival from a warp jump (`?arrive=warp`): a full-screen 2D canvas in which radial light streaks
// decelerate and shrink into points while the page fades in under them, then the overlay removes
// itself. It appears at once and holds at full speed until the page calls play() (its scene is
// ready), so loading happens "in hyperspace". With reduced motion it is a plain 300 ms fade.
// `?shot=arrive` freezes it mid-arrival for screenshots.

export interface Arrival {
  /** Begin the deceleration (idempotent). Resolves when the overlay is gone. */
  play(): Promise<void>;
  /** Screenshot pages: true when the overlay is frozen and the page should show its idle state. */
  frozen: boolean;
}

export interface ArriveOptions {
  /** Shown faintly at the centre while in transit, e.g. '档案馆 · ARCHIVE'. */
  label: string;
  reduced: boolean;
  /** Streak colours (the last is the rarest accent). */
  colors?: string[];
}

const PLAY = 1.4;
const HOLD_MAX = 6;
const FREEZE_U = 0.45;

/** Returns null unless the URL asks for an arrival. Other ?shot= states never get the overlay. */
export function startArrival(o: ArriveOptions): Arrival | null {
  const params = new URLSearchParams(location.search);
  if (params.get('arrive') !== 'warp') return null;
  const shot = params.get('shot');
  if (shot && shot !== 'arrive') return null;
  const frozen = shot === 'arrive';
  if (!frozen) {
    // A reload should not replay the jump.
    params.delete('arrive');
    const q = params.toString();
    history.replaceState(history.state, '', location.pathname + (q ? `?${q}` : '') + location.hash);
  }
  const arrival = o.reduced && !frozen ? fade() : streaks(o, frozen ? Number(params.get('u') ?? FREEZE_U) : null);
  document.documentElement.classList.remove('warp-arriving');
  return arrival;
}

function overlay<T extends HTMLElement>(el: T): T {
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;inset:0;z-index:2147483000;pointer-events:none;display:block;width:100%;height:100%';
  document.body.append(el);
  return el;
}

function fade(): Arrival {
  const el = overlay(document.createElement('div'));
  el.style.background = '#030405';
  el.style.transition = 'opacity 0.3s linear';
  let done: Promise<void> | null = null;
  const play = () =>
    (done ??= new Promise<void>((resolve) => {
      requestAnimationFrame(() => (el.style.opacity = '0'));
      setTimeout(() => (el.remove(), resolve()), 340);
    }));
  setTimeout(play, HOLD_MAX * 1000);
  return { play, frozen: false };
}

interface Star {
  x: number;
  y: number;
  z: number;
  c: number;
}

function streaks(o: ArriveOptions, freezeAt: number | null): Arrival {
  const canvas = overlay(document.createElement('canvas'));
  const ctx = canvas.getContext('2d')!;
  const colors = o.colors ?? ['#eaf3ff', '#9cc8ff', '#5d9bff', '#f5c451'];
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  let w = 0, h = 0;
  const size = () => {
    w = innerWidth;
    h = innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  };
  size();
  addEventListener('resize', size);

  let seed = 17;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const N = Math.min(320, Math.round((w * h) / 4200) + 80);
  const spawn = (s: Star, far: boolean) => {
    // Nothing straight ahead: the centre stays open like the end of a tunnel.
    const a = rnd() * Math.PI * 2, r = 0.08 + Math.pow(rnd(), 0.7) * 1.4;
    s.x = Math.cos(a) * r;
    s.y = Math.sin(a) * r;
    s.z = far ? 0.7 + rnd() * 0.3 : 0.04 + rnd() * 0.96;
    const k = rnd();
    s.c = k > 0.96 ? 3 : k > 0.6 ? 2 : k > 0.25 ? 1 : 0;
  };
  const stars: Star[] = Array.from({ length: N }, () => {
    const s = { x: 0, y: 0, z: 0, c: 0 };
    spawn(s, false);
    return s;
  });

  const V0 = 1.5; // depth units per second at full warp
  const SHUTTER = 0.09;
  let held = 0; // seconds since the overlay appeared
  let u = -1; // play progress; -1 while holding
  const speed = () => (u < 0 ? V0 : V0 * Math.pow(1 - u, 2.6));

  function advance(dt: number) {
    held += dt;
    if (u >= 0) u = Math.min(1, u + dt / PLAY);
    const v = speed();
    for (const s of stars) {
      s.z -= v * dt;
      if (s.z < 0.03) spawn(s, true);
    }
  }

  function draw() {
    const cx = w / 2, cy = h / 2, f = Math.max(w, h) * 0.32;
    const p = Math.max(0, u);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // The page shows through as the warp field thins out.
    const bg = 1 - smooth(0.05, 0.8, p);
    if (bg > 0) {
      ctx.fillStyle = `rgba(3,4,8,${bg.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
    const v = speed();
    const fadeOut = 1 - smooth(0.6, 1, p);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const s of stars) {
      const x0 = cx + (s.x / s.z) * f, y0 = cy + (s.y / s.z) * f;
      const zt = s.z + v * SHUTTER;
      const x1 = cx + (s.x / zt) * f, y1 = cy + (s.y / zt) * f;
      if ((x0 < -50 && x1 < -50) || (x0 > w + 50 && x1 > w + 50) || (y0 < -50 && y1 < -50) || (y0 > h + 50 && y1 > h + 50)) continue;
      const near = 1 - s.z;
      ctx.globalAlpha = Math.min(1, 0.25 + near * 0.9) * fadeOut;
      ctx.strokeStyle = colors[s.c] ?? colors[0];
      ctx.lineWidth = 0.6 + near * near * 2.6;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x0 + 0.01, y0);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    // Centre glow and the destination label, both gone by mid-arrival.
    const glow = (1 - smooth(0, 0.55, p)) * 0.32;
    if (glow > 0) {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(w, h) * 0.35);
      g.addColorStop(0, `rgba(200,225,255,${glow})`);
      g.addColorStop(1, 'rgba(60,110,255,0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    const label = 1 - smooth(0.1, 0.5, p);
    if (label > 0) {
      ctx.globalAlpha = label * 0.85;
      ctx.fillStyle = '#eaf3ff';
      ctx.textAlign = 'center';
      ctx.font = '500 11px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
      ctx.fillText('WARP · 抵达 ARRIVING', cx, cy + Math.min(w, h) * 0.2);
      ctx.font = '600 15px "PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
      ctx.fillText(o.label, cx, cy + Math.min(w, h) * 0.2 + 24);
    }
    // The hyperspace tone carried over from the departure (see .lab-warp in lab.css).
    const tone = 1 - Math.min(1, held / 0.4);
    if (tone > 0) {
      ctx.globalAlpha = tone * tone;
      ctx.fillStyle = '#070d1c';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalAlpha = 1;
  }

  if (freezeAt !== null) {
    // Deterministic: a short hold, then the deceleration up to freezeAt.
    for (let k = 0; k < 30; k++) advance(1 / 60);
    u = 0;
    while (u < freezeAt - 1e-6) advance(Math.min(1 / 60, (freezeAt - u) * PLAY));
    draw();
    return { play: () => Promise.resolve(), frozen: true };
  }

  let done: Promise<void> | null = null;
  let resolveDone = () => {};
  let last = performance.now();
  let raf = 0;
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    advance(dt);
    draw();
    if (u >= 1) {
      canvas.remove();
      removeEventListener('resize', size);
      resolveDone();
      return;
    }
    if (u < 0 && held > HOLD_MAX) play();
    raf = requestAnimationFrame(loop);
  };
  draw();
  raf = requestAnimationFrame(loop);
  // A hidden tab gets no frames: skip straight to the page.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && u >= 0) {
      cancelAnimationFrame(raf);
      u = 1;
      canvas.remove();
      resolveDone();
    }
  });
  function play() {
    if (!done) {
      done = new Promise<void>((r) => (resolveDone = r));
      if (u < 0) u = 0;
    }
    return done;
  }
  return { play, frozen: false };
}

function smooth(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
