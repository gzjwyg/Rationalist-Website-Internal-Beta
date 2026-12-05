type Point = { x: number; y: number };
type Press = Point & { block: HTMLElement; pointer: number; lang: string; timer: number };
const controls = 'a,button,input,select,textarea,summary,label,[contenteditable=true],[role=button],.term,.note,img,video,audio';

export function positionChapterMenu(menu: HTMLElement, point: Point) {
  const viewport = window.visualViewport;
  const left = (viewport?.offsetLeft ?? 0) + 8;
  const top = (viewport?.offsetTop ?? 0) + 8;
  const width = (viewport?.width ?? document.documentElement.clientWidth) - 16;
  const height = (viewport?.height ?? window.innerHeight) - 16;
  menu.style.maxHeight = `${Math.max(0, height)}px`;
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  const below = point.y + 12;
  const y = below + rect.height <= top + height ? below : point.y - 12 - rect.height;
  menu.style.left = `${Math.max(left, Math.min(point.x, left + width - rect.width))}px`;
  menu.style.top = `${Math.max(top, Math.min(y, top + height - rect.height))}px`;
}

export function initChapterPress(
  reader: HTMLElement, menu: HTMLElement,
  open: (block: HTMLElement, point: Point, lang: string) => void, close: () => void,
) {
  let pending: Press | null = null;
  let consumed: { pointer: number; until: number } | null = null;
  let lastPointerType = '';
  function cancel() {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.block.classList.remove('press-tracking');
    pending = null;
  }
  function textAt(target: EventTarget | null) {
    if (!(target instanceof Element) || target.closest(controls)) return null;
    const text = target.closest<HTMLElement>('.blk > .zh, .blk > .en');
    return text && reader.contains(text) ? text : null;
  }
  function show(press: Press) {
    cancel();
    consumed = { pointer: press.pointer, until: Infinity };
    open(press.block, press, press.lang);
  }
  document.addEventListener('pointerdown', e => {
    cancel();
    consumed = null;
    lastPointerType = e.pointerType;
    const selection = window.getSelection();
    if (!e.isPrimary || e.button !== 0 || !menu.hidden || (selection && !selection.isCollapsed)) return;
    const text = textAt(e.target);
    if (!text) return;
    const block = text.parentElement!;
    if (e.pointerType === 'touch' || e.pointerType === 'pen') block.classList.add('press-tracking');
    const press: Press = {block, pointer: e.pointerId, x: e.clientX, y: e.clientY, lang: text.classList.contains('en') ? 'en' : 'zh', timer: 0};
    press.timer = window.setTimeout(() => show(press), 500);
    pending = press;
  }, {passive: true});
  document.addEventListener('pointermove', e => {
    if (pending && e.pointerId === pending.pointer && Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > 9) cancel();
  }, {passive: true});
  function end(e: PointerEvent) {
    if (e.pointerId === pending?.pointer) cancel();
    if (consumed && e.pointerId === consumed.pointer) consumed.until = performance.now() + 750;
  }
  document.addEventListener('pointerup', end, {passive: true});
  document.addEventListener('pointercancel', end, {passive: true});
  reader.addEventListener('contextmenu', e => {
    const text = textAt(e.target);
    if (!text) return;
    if (consumed && consumed.until > performance.now()) { e.preventDefault(); return; }
    if (pending) {
      e.preventDefault();
      show(pending);
    } else if (lastPointerType !== 'touch' && e.button === 2 && window.getSelection()?.isCollapsed) {
      e.preventDefault();
      open(text.parentElement!, {x: e.clientX, y: e.clientY}, text.classList.contains('en') ? 'en' : 'zh');
    }
  });
  // Ignore only the compatibility click from this press; a fresh pointerdown
  // above re-enables the very next deliberate tap, including on a menu item.
  document.addEventListener('click', e => {
    if (!consumed || e.detail === 0 || performance.now() > consumed.until) return;
    consumed = null;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  reader.addEventListener('keydown', e => {
    if (!(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return;
    const button = (e.target as Element).closest<HTMLButtonElement>('.blk-menu-key, .blk-act');
    if (button) { e.preventDefault(); button.click(); }
  });
  const dismiss = () => { cancel(); consumed = null; if (!menu.hidden) close(); };
  window.addEventListener('scroll', e => {
    if (e.target instanceof Node && menu.contains(e.target)) return;
    dismiss();
  }, {passive: true, capture: true});
  window.addEventListener('blur', dismiss);
  window.addEventListener('resize', dismiss);
  document.addEventListener('visibilitychange', () => { if (document.hidden) dismiss(); });
}
