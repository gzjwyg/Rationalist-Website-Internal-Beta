// 鼠鼠, the assistant Rat-webs shares with Nobody: the <companion-dock> web component, served by
// the shared account service at /api/companion/v1/ (gzjwyg/shared-account companion/). It
// replaced 小理 (docs/GUIDE.md).
//
// This file is the site's side: her lines (lib/companion-script.ts), the hint, the suggestion
// form, where the tour's spots are, and who is signed in. Everything else — the character, her
// outfits, the wardrobe, napping, the greeting and the tour — is the shared component's. If the
// account service is down, the script does not load and the page simply has no assistant.

import { SIGN_IN } from '../config.ts';
import { api } from './http.ts';
import { escapeHtml as esc, load, type RecentItem } from './store.ts';
import { status } from './progress.ts';
import { todaysMissions } from './missions.ts';
import { freshSince, previousVisit } from './fresh.ts';
import { getMe, login } from './account.ts';
import { missionDone } from '../lib/missions.ts';
import { nextStep } from '../lib/progression.ts';
import { FAQ, GREETING, HINTS, MENU, PAGES, PAGE_UNKNOWN, REACTIONS, SIGN_IN_REASON, SUGGEST, TOUR, TOUR_END } from '../lib/companion-script.ts';
import type { Me } from '../lib/api.ts';

/** The parts of <companion-dock> this site uses (its README lists them all). */
interface Panel {
  say(text: string | null, mood?: string): void;
  back(): void;
}
interface Dock extends HTMLElement {
  configure(config: object): void;
  setSignedIn(signedIn: boolean): Promise<void>;
  cheer(text?: string): void;
}

interface Hint {
  text: string;
  label: string;
  href: string;
}

/** One hint per visit, from facts the browser already has. In priority order. */
async function findHint(): Promise<Hint | null> {
  const st = await status();
  const step = nextStep(st.xp, st.level);
  if (SIGN_IN && step?.exam && step.xpMissing === 0) return { ...HINTS.exam(step.rule.level, step.rule.zh), href: `/exams/${step.exam}/` };
  const half = load<RecentItem[]>('recent', []).find((r) => r.block < r.total && r.url !== location.pathname);
  if (half) return { ...HINTS.resume(half.title), href: half.url };
  const since = previousVisit();
  if (since) {
    const fresh = await freshSince(since).catch((e: Error) => (console.warn('companion: no news', e.message), []));
    if (fresh.length) return { ...HINTS.fresh(fresh.length), href: '/' };
  }
  const left = todaysMissions().filter((m) => !missionDone(m)).length;
  if (left > 0) return { ...HINTS.missions(left), href: '/train/' };
  return null;
}

/** The suggestion form, sent to the team (POST /feedback, kind: other). */
function suggest(into: HTMLElement, panel: Panel) {
  into.innerHTML = `<h3 style="margin:0">${esc(MENU.suggest)}</h3><p>${esc(SUGGEST.prompt)}</p>
    <textarea class="c-input" rows="4" maxlength="2000" aria-label="${esc(MENU.suggest)}"></textarea>
    <div class="c-row"><button type="button" class="c-btn primary" data-send>${esc(MENU.send)}</button><button type="button" class="c-btn" data-back>返回</button></div>`;
  const text = into.querySelector('textarea')!;
  const send = into.querySelector<HTMLButtonElement>('[data-send]')!;
  into.querySelector('[data-back]')!.addEventListener('click', () => panel.back());
  send.addEventListener('click', async () => {
    const message = text.value.trim();
    if (!message) return panel.say(SUGGEST.empty, 'sheepish');
    send.disabled = true;
    try {
      await api('/feedback', {
        body: { page_url: location.pathname, page_title: document.title, block_id: null, kind: 'other', message, suggestion: null, contact: null, text_zh: null, text_en: null },
      });
      into.innerHTML = '';
      panel.say(SUGGEST.sent, 'pleased');
    } catch (e) {
      panel.say((e as Error).message, 'sheepish');
      send.disabled = false;
    }
  });
}

/** What a tour step lights up: a nav link, or 'me' for the level chip. The header shows itself. */
function spot(where: string): HTMLElement | null {
  document.documentElement.classList.remove('hdr-hidden');
  return where === 'me'
    ? document.querySelector<HTMLElement>('[data-lv-chip]:not([hidden])')
    : document.querySelector<HTMLElement>(`.site-nav a[href="${CSS.escape(where)}"]`);
}

export async function initCompanion() {
  const dock = document.querySelector<Dock>('companion-dock');
  if (!dock) return;
  await customElements.whenDefined('companion-dock');
  dock.configure({
    site: 'rat-webs',
    corner: 'left',
    script: { greeting: GREETING, tour: TOUR, tourEnd: TOUR_END, pages: PAGES, pageUnknown: PAGE_UNKNOWN, faq: FAQ, reactions: { wave: REACTIONS.wave } },
    hint: findHint,
    actions: [{ id: 'suggest', label: MENU.suggest, render: suggest }],
    spot,
    ...(SIGN_IN ? { signIn: () => void login(SIGN_IN_REASON) } : {}),
  });
  if (!SIGN_IN) return;
  const signedIn = async (me: Me | null) => {
    await dock.setSignedIn(!!me);
  };
  document.addEventListener('rw:account', (e) => void signedIn((e as CustomEvent<Me | null>).detail));
  // A browser without the site's account flag asks once per session (account.ts), so readers
  // signed in on Nobody are recognised here too.
  void getMe().then(signedIn);
}
