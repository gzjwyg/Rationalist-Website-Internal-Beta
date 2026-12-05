// First-visit guide and the help button for /lab/ pages (docs/LAB_UI.md).
//
//   const guide = coach('galaxy', [
//     { target: '#gx-outliner', title: '势力', body: '点一个势力，镜头飞到它的星区。' },
//     { target: () => scene.screenPoint(systemId), title: '星系', body: '双击一颗星系查看详情。' },
//     { title: '随时回来', body: '右上角的 ? 会再次打开这份说明。' },
//   ]);
//   guide.maybeStart();          // after the page's opening has finished
//   mountHelp(() => guide.start());
//
// A step's target is a CSS selector, an element, or a function returning a screen rectangle or
// circle (for things in the 3D scene). Steps whose target is missing are skipped. The guide runs
// once per page per browser; ?coach=1 forces it, and it never runs in ?shot= screenshots unless
// asked for with ?coach=1.
//
// Minimal UI: pass `chrome` (selectors of the page's HUD) and, once the guide has been seen, those
// fade out, leaving one toggle (or the H key) to bring them back. While the HUD shows, the toggle
// sits in the page's tool row (`toggleIn`); once minimised it floats in the top-right corner.
// Panels the visitor opens are not chrome and keep showing. The choice is remembered per page;
// ?chrome=min shows it in shots.

import './ui.css';

type Rect = { x: number; y: number; w: number; h: number };
type Circle = { x: number; y: number; r: number };
export type CoachTarget = string | Element | (() => Rect | Circle | null);

export interface CoachStep {
  title: string;
  body: string;
  target?: CoachTarget;
}

export interface Coach {
  /** Start unless this browser has already seen (or skipped) the guide; otherwise apply the
   *  minimal UI. Call it once the page's opening is over. */
  maybeStart(): void;
  start(): void;
  readonly active: boolean;
}

const KEY = (page: string) => `rw:lab:coach:${page}`;
const params = new URLSearchParams(location.search);

function seen(page: string): boolean {
  try {
    return localStorage.getItem(KEY(page)) === '1';
  } catch {
    return false;
  }
}

function markSeen(page: string) {
  try {
    localStorage.setItem(KEY(page), '1');
  } catch {
    /* private mode: the guide may show again, which is harmless */
  }
}

function resolve(t: CoachTarget | undefined): Rect | Circle | null {
  if (!t) return null;
  if (typeof t === 'function') return t();
  const el = typeof t === 'string' ? document.querySelector(t) : t;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

export function coach(page: string, steps: CoachStep[], opts: { onEnd?: () => void; chrome?: string[]; toggleIn?: string } = {}): Coach {
  let root: HTMLDivElement | null = null;
  let i = 0;
  const ui = opts.chrome ? chromeToggle(page, opts.chrome, opts.toggleIn) : null;
  let minAfter = false;

  function end() {
    root?.remove();
    root = null;
    const first = !seen(page);
    markSeen(page);
    removeEventListener('resize', place);
    removeEventListener('keydown', onKey);
    // After the first guide, tidy the screen away; after a replay, go back to how it was.
    if (ui) ui.set(first || minAfter ? true : ui.saved() === 'min', first);
    opts.onEnd?.();
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') end();
    else if (e.key === 'Enter' || e.key === 'ArrowRight') next();
  }

  function next() {
    i += 1;
    if (i >= steps.length) end();
    else place();
  }

  function place() {
    if (!root) return;
    // Skip steps whose target is not on screen (e.g. a phone layout without that control).
    while (i < steps.length && steps[i].target && !resolve(steps[i].target)) i += 1;
    if (i >= steps.length) return end();
    const step = steps[i];
    const t = resolve(step.target);
    const W = innerWidth;
    const H = innerHeight;
    const pad = 8;
    let hole = '';
    let ring = '';
    let anchor = { x: W / 2, y: H / 2, below: true };
    if (t && 'r' in t) {
      const r = t.r + pad;
      hole = `<circle cx="${t.x}" cy="${t.y}" r="${r}" fill="#000"/>`;
      ring = `<circle class="ui-coach-ring" cx="${t.x}" cy="${t.y}" r="${r}"/>`;
      anchor = { x: t.x, y: t.y + r, below: t.y < H * 0.55 };
      if (!anchor.below) anchor.y = t.y - r;
    } else if (t) {
      const x = t.x - pad, y = t.y - pad, w = t.w + pad * 2, h = t.h + pad * 2;
      hole = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#000"/>`;
      ring = `<rect class="ui-coach-ring" x="${x}" y="${y}" width="${w}" height="${h}" rx="4"/>`;
      anchor = { x: x + w / 2, y: y + h, below: y + h / 2 < H * 0.55 };
      if (!anchor.below) anchor.y = y;
    }
    const last = i === steps.length - 1;
    root.innerHTML = `
      <svg aria-hidden="true"><defs><mask id="ui-coach-mask"><rect width="100%" height="100%" fill="#fff"/>${hole}</mask></defs>
        <rect width="100%" height="100%" fill="rgba(0,0,0,0.62)" mask="url(#ui-coach-mask)"/>${ring}</svg>
      <div class="ui-coach-card" role="dialog" aria-modal="true" aria-labelledby="ui-coach-title">
        <div class="ui-coach-n">操作说明 · ${i + 1} / ${steps.length}</div>
        <h2 id="ui-coach-title"></h2>
        <p></p>
        <div class="ui-coach-actions">
          <button type="button" class="ui-btn" data-skip>${last ? '关闭' : '跳过'}</button>
          <button type="button" class="ui-btn is-primary" data-next>${last ? '开始探索' : '下一步'}</button>
        </div>
      </div>`;
    root.querySelector('h2')!.textContent = step.title;
    root.querySelector('p')!.textContent = step.body;
    const card = root.querySelector<HTMLElement>('.ui-coach-card')!;
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    const left = Math.max(16, Math.min(W - cw - 16, anchor.x - cw / 2));
    const top = t ? (anchor.below ? anchor.y + 14 : anchor.y - ch - 14) : (H - ch) / 2;
    card.style.left = `${left}px`;
    card.style.top = `${Math.max(16, Math.min(H - ch - 16, top))}px`;
    root.querySelector('[data-skip]')!.addEventListener('click', end);
    root.querySelector('[data-next]')!.addEventListener('click', next);
    root.querySelector<HTMLButtonElement>('[data-next]')!.focus();
  }

  function start() {
    if (root || !steps.length) return;
    // The guide points at the HUD, so show it while the guide runs.
    if (ui) {
      minAfter = ui.isMin();
      ui.set(false, false, false);
    }
    i = 0;
    root = document.createElement('div');
    root.className = 'ui-coach';
    document.body.append(root);
    addEventListener('resize', place);
    addEventListener('keydown', onKey);
    place();
  }

  return {
    maybeStart() {
      const forced = params.get('coach') === '1';
      if (params.has('shot') && !forced) {
        if (ui && params.get('chrome') === 'min') ui.set(true, false, false);
        return;
      }
      if (forced || !seen(page)) start();
      else if (ui) ui.set(ui.saved() !== 'full', false, false);
    },
    start,
    get active() {
      return !!root;
    },
  };
}

/** The "?" button in the top-right corner. Pass a container to place it inside a page's HUD. */
export function mountHelp(open: () => void, container: HTMLElement = document.body): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ui-btn ui-help';
  b.textContent = '?';
  b.title = '操作说明';
  b.setAttribute('aria-label', '操作说明');
  b.addEventListener('click', open);
  container.append(b);
  return b;
}

/** A label chip that follows the pointer while it is over something clickable in the 3D scene. */
export function targetChip(): { show(text: string, x: number, y: number): void; hide(): void } {
  const el = document.createElement('div');
  el.className = 'ui-target-chip';
  el.hidden = true;
  document.body.append(el);
  return {
    show(text, x, y) {
      el.textContent = text;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.hidden = false;
    },
    hide() {
      el.hidden = true;
    },
  };
}

/** Hides the page's HUD (minimal UI) behind one toggle; see the header. */
function chromeToggle(page: string, selectors: string[], hostSel?: string) {
  const KEY = `rw:lab:chrome:${page}`;
  let btn: HTMLButtonElement | null = null;
  let min = false;

  const saved = (): 'min' | 'full' | null => {
    try {
      const v = localStorage.getItem(KEY);
      return v === 'min' || v === 'full' ? v : null;
    } catch {
      return null;
    }
  };
  const save = (v: 'min' | 'full') => {
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* private mode: the choice lasts for this page view */
    }
  };

  function mount() {
    if (btn) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ui-btn ui-chrome-toggle';
    btn.addEventListener('click', () => set(!min, false));
    document.body.append(btn);
    addEventListener('keydown', (e) => {
      if (e.key !== 'h' && e.key !== 'H') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return;
      set(!min, false);
    });
  }

  /** remember: store the choice (only for the visitor's own toggles and the first guide). */
  function set(next: boolean, announce: boolean, remember = true) {
    mount();
    min = next;
    for (const s of selectors) document.querySelectorAll<HTMLElement>(s).forEach((el) => el.classList.add('ui-chromeable'));
    document.body.classList.toggle('ui-min', min);
    // In the page's tool row while the HUD shows; floating in the corner when it is hidden.
    const host = hostSel ? document.querySelector<HTMLElement>(hostSel) : null;
    if (min || !host) document.body.append(btn!);
    else if (btn!.parentElement !== host) host.append(btn!);
    btn!.classList.toggle('is-floating', min || !host);
    btn!.textContent = min ? '◐ 显示界面' : '◑ 收起界面';
    btn!.title = min ? '显示界面（H）' : '收起界面，只看画面（H）';
    btn!.setAttribute('aria-label', btn!.title);
    btn!.setAttribute('aria-pressed', String(!min));
    if (remember) save(min ? 'min' : 'full');
    if (announce && min) {
      const tip = document.createElement('div');
      tip.className = 'ui-chrome-tip';
      // The H key only exists on a keyboard.
      tip.textContent = matchMedia('(hover: none)').matches ? '界面已收起：点这里显示' : '界面已收起：点这里或按 H 显示';
      document.body.append(tip);
      setTimeout(() => tip.remove(), 4200);
    }
  }

  return { set, saved, isMin: () => min };
}
