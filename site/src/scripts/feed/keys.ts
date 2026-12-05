export interface KeyContext {
  list: HTMLElement;
  snap: boolean;
  reduced: boolean;
  like: (el: HTMLElement) => void;
  toggleSave: (el: HTMLElement) => void;
}

export function initKeys(ctx: KeyContext) {
  const { list, snap, reduced, like, toggleSave } = ctx;
  // ---- keyboard: J/K move between cards, L like, S save, O open
  let focused: HTMLElement | null = null;
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement).tagName;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target as HTMLElement).isContentEditable) return;
    const all = [...list.querySelectorAll<HTMLElement>('.fc:not(.fc-skel):not(.fc-end)')];
    if (!all.length) return;
    const k = e.key.toLowerCase();
    if (k === 'j' || k === 'k') {
      const top = all.findIndex((el) => el.getBoundingClientRect().top > (snap ? 70 : 110));
      const cur = focused && all.includes(focused) ? all.indexOf(focused) : Math.max(0, top - 1);
      focused = all[Math.max(0, Math.min(all.length - 1, cur + (k === 'j' ? 1 : -1)))];
      focused.focus({ preventScroll: true });
      focused.scrollIntoView({ block: snap ? 'start' : 'center', behavior: reduced ? 'auto' : 'smooth' });
    } else if (focused && k === 'l') like(focused);
    else if (focused && k === 's') toggleSave(focused);
    else if (focused && k === 'o') focused.querySelector<HTMLAnchorElement>('a.fc-main')?.click();
  });

}
