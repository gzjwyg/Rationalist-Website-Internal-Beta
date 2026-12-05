// Identity v2: this site owns its session; the provider owns email-code screens.
import { api, ApiFailure } from './http.ts';
import { escapeHtml, load, save, toast } from './store.ts';
import type { Me } from '../lib/api.ts';
import { SIGN_IN } from '../config.ts';

const FLAG = 'account';
const PROBED = 'rw:account-probed';
const SILENT = 'rw:identity-silent-attempted';
const SIGNED_OUT = 'rw:identity-signed-out';
let current: Promise<Me | null> | null = null;
let unreachable = false;

export function hasAccount(): boolean {
  return SIGN_IN && load<boolean>(FLAG, false);
}

function probed(): boolean {
  try {
    if (sessionStorage.getItem(PROBED)) return true;
    sessionStorage.setItem(PROBED, '1');
  } catch {
    return true; // No session storage: stay quiet rather than ask on every page.
  }
  return false;
}

/** The logged-in reader, or null. Cached for the page. */
export function getMe(force = false): Promise<Me | null> {
  if (!SIGN_IN) return Promise.resolve(null);
  if (!hasAccount() && (current || probed()) && !force) return current ?? Promise.resolve(null);
  if (!current || force)
    current = api<Me>('/me')
      .then((me) => {
        unreachable = false;
        try { sessionStorage.removeItem(SILENT); } catch { /* Silent sign-in is optional. */ }
        if (!hasAccount()) save(FLAG, true);
        return me;
      })
      .catch((e) => {
        // 401: the session ended. Anything else: the account service did not answer, which is
        // not the same as being logged out (accountUnreachable() tells the pages).
        if (e instanceof ApiFailure && e.status === 401) {
          // Renew silently only for a browser that was signed in here and did not sign out: a
          // first-time visitor is never sent away to check (one tap on 登录 is instant anyway when
          // the shared account is already signed in).
          const wasSignedIn = hasAccount();
          save(FLAG, false);
          if (wasSignedIn && !load<boolean>(SIGNED_OUT, false)) {
            try {
              // Access follows the provider session: one fallback only after an actual 401.
              if (!sessionStorage.getItem(SILENT)) {
                sessionStorage.setItem(SILENT, '1');
                location.replace('/api/auth/login?prompt=none&return_to=' + encodeURIComponent(location.pathname + location.search + location.hash));
              }
            } catch { /* A reader can still choose explicit sign-in without session storage. */ }
          }
        }
        else unreachable = true;
        return null;
      });
  return current;
}

/** True when this browser is logged in but the last /me request got no answer. */
export function accountUnreachable(): boolean {
  return unreachable && hasAccount();
}

function announce(me: Me | null) {
  current = Promise.resolve(me);
  document.dispatchEvent(new CustomEvent<Me | null>('rw:account', { detail: me }));
}

export async function logout(): Promise<void> {
  if (!SIGN_IN) return;
  const result = await api<{ global_logout_url: string }>('/auth/logout', { method: 'POST' });
  save(FLAG, false);
  save(SIGNED_OUT, true);
  announce(null);
  const everywhere = await choose('已退出理性文库', '要不要也退出共享账号？这样 Nobody 也会一起退出。', [
    { value: 'all', label: '全部退出' },
    { value: 'local', label: '只退出本站', primary: true },
  ]);
  if (everywhere === 'all') location.assign(result.global_logout_url);
  else toast('已退出本网站');
}

/**
 * Sign-in happens on the shared account page, which returns to this page afterwards. When the reader
 * pressed something that needs an account, say why first (the old dialog's reason), so leaving the
 * page is never a surprise. Resolves with null if they decide not to.
 */
export async function login(reason?: string): Promise<Me | null> {
  if (!SIGN_IN) return null;
  if (reason) {
    const go = await choose('登录理性文库', reason, [
      { value: 'cancel', label: '取消' },
      { value: 'go', label: '前往登录', primary: true },
    ], '登录在共享账号页面完成，用邮箱验证码，完成后回到这一页。');
    if (go !== 'go') return null;
  }
  save(SIGNED_OUT, false);
  location.assign('/api/auth/login?return_to=' + encodeURIComponent(location.pathname + location.search + location.hash));
  return new Promise(() => {});
}

interface Option { value: string; label: string; primary?: boolean }

/** A small in-page choice instead of the browser's pop-up box. Resolves with the value, or null if closed. */
function choose(title: string, text: string, options: Option[], note?: string): Promise<string | null> {
  const dlg = document.createElement('dialog');
  dlg.className = 'login-dlg';
  dlg.innerHTML = '<form method="dialog"><h2></h2><p class="login-reason"></p><p class="login-note"></p><div class="actions"></div></form>';
  dlg.querySelector('h2')!.textContent = title;
  dlg.querySelector('.login-reason')!.textContent = text;
  const noteEl = dlg.querySelector<HTMLElement>('.login-note')!;
  if (note) noteEl.textContent = note;
  else noteEl.remove();
  const actions = dlg.querySelector('.actions')!;
  for (const option of options) {
    const button = document.createElement('button');
    button.className = option.primary ? 'btn primary' : 'btn';
    button.value = option.value;
    button.textContent = option.label;
    actions.append(button);
  }
  document.body.append(dlg);
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => {
      const value = dlg.returnValue;
      dlg.remove();
      resolve(value && value !== 'cancel' ? value : null);
    }, { once: true });
    dlg.showModal();
    dlg.querySelector<HTMLButtonElement>('button.primary')?.focus();
  });
}

/** "读者1234 · L1" for small badges. */
export function nameTag(me: Pick<Me, 'name' | 'level'>): string {
  return `${escapeHtml(me.name)} <span class="lv-tag">L${me.level}</span>`;
}
