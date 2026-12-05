import type { ReaderContext } from './context.ts';
import { $, esc } from './dom.ts';
import { placeSidenotes } from './sidenote-layout.ts';

export function init(ctx: ReaderContext) {
  const { reader } = ctx;
  // ---- margin notes (sidenotes), as on gwern.net and in Tufte's books: on wide screens each
  // footnote sits in the right margin beside the line that cites it, pushed down only as far as
  // needed not to overlap the one above. The 注释 section stays; screen readers and the keyboard
  // use the references and that section, so the margin copy is hidden from them.
  const fnBlocks = reader.querySelectorAll<HTMLElement>('.fn-blk');
  const bodyBlocks = $<HTMLElement>(':scope > .narrow > .blocks', reader) ?? $<HTMLElement>('.blocks', reader);
  if (fnBlocks.length && bodyBlocks) {
    const host = bodyBlocks.parentElement!;
    const col = document.createElement('aside');
    col.className = 'sidenotes';
    col.setAttribute('aria-hidden', 'true');
    col.hidden = true;
    host.classList.add('has-sidenotes');
    host.append(col);
    const wide = matchMedia('(min-width: 1400px)');
    const notes: { label: string; ref: HTMLAnchorElement; blk: HTMLElement; el: HTMLElement }[] = [];
    for (const ref of bodyBlocks.querySelectorAll<HTMLAnchorElement>('.fnref a[data-fn]')) {
      const label = ref.dataset.fn!;
      if (notes.some((n) => n.label === label)) continue;
      const blk = document.getElementById(`fn-${label}`)?.closest<HTMLElement>('.blk');
      if (!blk) continue;
      const el = document.createElement('div');
      el.className = 'sidenote';
      el.dataset.fn = label;
      col.append(el);
      notes.push({ label, ref, blk, el });
    }
    const fill = () => {
      const mode = document.documentElement.dataset.mode;
      for (const n of notes) {
        const zh = n.blk.querySelector<HTMLElement>(':scope > .zh');
        const en = n.blk.querySelector<HTMLElement>(':scope > .en');
        const body = (mode === 'en' ? en ?? zh : zh ?? en)!;
        n.el.innerHTML = `<span class="sn-n">${esc(n.ref.textContent ?? '')}</span><div lang="${body.lang}">${body.innerHTML}</div>`;
        n.el.querySelectorAll<HTMLElement>('a, button, [tabindex]').forEach((x) => (x.tabIndex = -1));
      }
    };
    let filledFor = '';
    let queued = false;
    const layout = () => {
      queued = false;
      const mode = document.documentElement.dataset.mode ?? 'zh';
      // Side by side, the two languages take the margins.
      const on = wide.matches && notes.length > 0 && !(mode === 'bi' && reader.classList.contains('has-en'));
      col.hidden = !on;
      reader.classList.toggle('sidenotes-on', on);
      if (!on) return;
      if (filledFor !== mode) {
        fill();
        filledFor = mode;
      }
      const base = col.getBoundingClientRect().top;
      const tops = placeSidenotes(notes.map((n) => ({ top: n.ref.getBoundingClientRect().top, height: n.el.offsetHeight })), base);
      notes.forEach((n, i) => { n.el.style.top = `${tops[i]}px`; });
    };
    const later = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(layout);
    };
    layout();
    wide.addEventListener('change', later);
    document.addEventListener('rw:pref', later);
    // Pictures loading, a spoiler opened, the text size changed: the lines move, so do the notes.
    new ResizeObserver(later).observe(bodyBlocks);
    void document.fonts?.ready.then(later);
    // Reference and note light up together.
    const pair = (label: string | undefined, on: boolean) => {
      if (!label) return;
      notes.find((n) => n.label === label)?.el.classList.toggle('hl', on);
      bodyBlocks.querySelectorAll(`.fnref a[data-fn="${CSS.escape(label)}"]`).forEach((a) => a.classList.toggle('hl', on));
    };
    const labelAt = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.<HTMLElement>('.fnref a[data-fn], .sidenote')?.dataset.fn;
    for (const root of [bodyBlocks, col]) {
      root.addEventListener('pointerover', (e) => pair(labelAt(e.target), true));
      root.addEventListener('pointerout', (e) => labelAt(e.target) !== labelAt(e.relatedTarget) && pair(labelAt(e.target), false));
    }
  }

}
