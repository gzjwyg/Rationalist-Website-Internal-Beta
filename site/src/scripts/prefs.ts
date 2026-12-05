// Reader preferences: theme, text size, font, display mode, term hints.
// Stored as plain strings under rw:<name> so the inline <head> script in
// Base.astro can apply them before first paint.

export type PrefName = 'theme' | 'size' | 'font' | 'mode' | 'terms';

const DEFAULTS: Record<PrefName, string> = { theme: 'auto', size: 'm', font: 'sans', mode: 'zh', terms: 'on' };

export function getPref(name: PrefName): string {
  try {
    return localStorage.getItem(`rw:${name}`) ?? DEFAULTS[name];
  } catch {
    return DEFAULTS[name];
  }
}

const THEME_COLOR: Record<string, string> = { light: '#fcfbf8', sepia: '#f4ecd8', dark: '#151514' };

function apply(name: PrefName, value: string) {
  const d = document.documentElement.dataset;
  const isDefault = value === DEFAULTS[name];
  if (name === 'theme')
    document.querySelectorAll<HTMLMetaElement>('meta[data-tc]').forEach((m) => (m.content = THEME_COLOR[value] ?? THEME_COLOR[m.dataset.tc!]));
  if (name === 'theme' || name === 'size' || name === 'font') {
    if (isDefault) delete d[name];
    else d[name] = value;
  } else d[name] = value;
}

export function setPref(name: PrefName, value: string) {
  try {
    localStorage.setItem(`rw:${name}`, value);
  } catch {
    /* ignore */
  }
  apply(name, value);
  document.dispatchEvent(new CustomEvent('rw:pref', { detail: { name, value } }));
}

/** Wire up every `.seg[data-pref]` group of buttons with data-value under root. */
export function bindPrefButtons(root: ParentNode = document) {
  const groups = root.querySelectorAll<HTMLElement>('.seg[data-pref]');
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
