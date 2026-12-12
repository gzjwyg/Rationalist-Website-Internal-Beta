// Reader preferences: theme, text size, font, line spacing, display mode, term hints.
// Stored as plain strings under rw:<name> so the inline <head> script in
// Base.astro can apply them before first paint. A custom theme also keeps its two colours
// under rw:bg and rw:fg.

export type PrefName = 'theme' | 'size' | 'font' | 'leading' | 'mode' | 'terms';

const DEFAULTS: Record<PrefName, string> = { theme: 'auto', size: 'm', font: 'sans', leading: 'normal', mode: 'zh', terms: 'on' };

export function getPref(name: PrefName): string {
  try {
    return localStorage.getItem(`rw:${name}`) ?? DEFAULTS[name];
  } catch {
    return DEFAULTS[name];
  }
}

/** The browser bar's colour for each theme (the same list is in Base.astro's inline script). */
const THEME_COLOR: Record<string, string> = { light: '#fcfbf8', sepia: '#f4ecd8', green: '#e1ebdc', dark: '#151514', black: '#000000' };

/** The colours a custom theme starts from: the ones on screen when 自定义 is first chosen. */
export function customColors(): { bg: string; fg: string } {
  const css = getComputedStyle(document.documentElement);
  const stored = (k: string) => {
    try {
      return localStorage.getItem(`rw:${k}`);
    } catch {
      return null;
    }
  };
  return { bg: stored('bg') ?? toHex(css.getPropertyValue('--bg')), fg: stored('fg') ?? toHex(css.getPropertyValue('--text')) };
}

/** WCAG relative luminance of a #rrggbb colour. */
export function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** WCAG contrast ratio of two #rrggbb colours, 1–21. Body text wants 4.5 or more. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Any CSS colour the browser computed (rgb() or #hex) as #rrggbb. */
function toHex(value: string): string {
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  const m = v.match(/\d+(\.\d+)?/g);
  if (!m || m.length < 3) return '#ffffff';
  return '#' + m.slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('');
}

/** Puts a custom theme's colours on <html>; data-tone tells dark backgrounds from light ones. */
function applyCustom(on: boolean) {
  const root = document.documentElement;
  if (!on) {
    root.style.removeProperty('--bg');
    root.style.removeProperty('--text');
    delete root.dataset.tone;
    return;
  }
  const { bg, fg } = customColors();
  root.style.setProperty('--bg', bg);
  root.style.setProperty('--text', fg);
  root.dataset.tone = luminance(bg) < 0.18 ? 'dark' : 'light';
}

function apply(name: PrefName, value: string) {
  const d = document.documentElement.dataset;
  const isDefault = value === DEFAULTS[name];
  if (name === 'theme') {
    applyCustom(value === 'custom');
    const custom = value === 'custom' ? customColors().bg : undefined;
    document.querySelectorAll<HTMLMetaElement>('meta[data-tc]').forEach((m) => (m.content = custom ?? THEME_COLOR[value] ?? THEME_COLOR[m.dataset.tc!]));
  }
  if (name === 'theme' || name === 'size' || name === 'font' || name === 'leading') {
    if (isDefault) delete d[name];
    else d[name] = value;
  } else d[name] = value;
}

/** Saves one of a custom theme's colours and shows it at once. */
export function setCustomColor(which: 'bg' | 'fg', hex: string) {
  try {
    localStorage.setItem(`rw:${which}`, hex);
  } catch {
    /* ignore */
  }
  if (getPref('theme') === 'custom') apply('theme', 'custom');
  document.dispatchEvent(new CustomEvent('rw:pref', { detail: { name: 'theme', value: 'custom' } }));
}

/** Forgets the custom colours, so the next custom theme starts from what is on screen. */
export function resetCustomColors() {
  try {
    localStorage.removeItem('rw:bg');
    localStorage.removeItem('rw:fg');
  } catch {
    /* ignore */
  }
}

export function setPref(name: PrefName, value: string) {
  try {
    // A custom theme starts from the colours on screen; keep them so the next page opens the same.
    if (name === 'theme' && value === 'custom') {
      const { bg, fg } = customColors();
      localStorage.setItem('rw:bg', bg);
      localStorage.setItem('rw:fg', fg);
    }
    localStorage.setItem(`rw:${name}`, value);
  } catch {
    /* ignore */
  }
  apply(name, value);
  document.dispatchEvent(new CustomEvent('rw:pref', { detail: { name, value } }));
}

/** Wire up every `[data-pref]` group of buttons with data-value under root: the segmented controls
 *  and the theme swatches. */
export function bindPrefButtons(root: ParentNode = document) {
  const groups = root.querySelectorAll<HTMLElement>('[data-pref]');
  const sync = () => {
    groups.forEach((g) => {
      const value = getPref(g.dataset.pref as PrefName);
      g.querySelectorAll<HTMLButtonElement>('button[data-value]').forEach((b) =>
        b.setAttribute('aria-pressed', String(b.dataset.value === value)),
      );
    });
  };
  groups.forEach((g) =>
    g.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-value]');
      if (b) setPref(g.dataset.pref as PrefName, b.dataset.value!);
    }),
  );
  document.addEventListener('rw:pref', sync);
  sync();
}
