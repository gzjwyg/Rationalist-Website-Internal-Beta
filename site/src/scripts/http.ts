// JSON calls to the backend (api/openapi.yaml). Errors carry the contract's code and Chinese message.

import { ASK } from '../config.ts';
import type { ApiError } from '../lib/api.ts';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requiredLevel?: number,
    /** The whole error object, for codes that carry more (request_id, max_pledge). */
    readonly detail: ApiError['error'] | null = null,
  ) {
    super(message);
  }
}

type Init = { method?: string; body?: unknown };

/** This site's backend, under /api. */
export const api = <T>(path: string, init: Init = {}) => request<T>(ASK.apiBase + path, init);

/** Account data forwarded by this site's server; sign-in uses /api/auth/login. */
export const account = <T>(path: string, init: Init = {}) => request<T>('/api/account' + path, init);

async function request<T>(url: string, init: Init): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiFailure(0, 'network', '网络连接失败，请稍后再试。');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as T | ApiError | null;
  if (!res.ok) {
    const e = (data as ApiError | null)?.error;
    throw new ApiFailure(res.status, e?.code ?? 'http_' + res.status, e?.message ?? `服务暂时不可用（${res.status}）。`, e?.required_level, e ?? null);
  }
  return data as T;
}
