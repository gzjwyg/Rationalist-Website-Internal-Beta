// POST /api/ask exactly as the real Ask page does (src/scripts/ask.ts, api/openapi.yaml):
// SSE events meta / delta / citations / done / error, with the JSON fallback.
// Events are handed to a callback one by one, so the core can react to every token.

import { ASK } from '../../config.ts';
import type { AskRequest, AskResponse } from '../../lib/api.ts';

export type AskEvent =
  | { event: 'meta'; data: { answer_id: string; model: AskResponse['model'] } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'citations'; data: { citations: AskResponse['citations'] } }
  | {
      event: 'done';
      data: { covered: boolean; not_covered_reason?: AskResponse['not_covered_reason']; spoiler_applied?: AskResponse['spoiler_applied'] };
    };

export class AskError extends Error {
  constructor(
    public text: string,
    public status = 0,
  ) {
    super(text);
  }
}

async function* sse(res: Response): AsyncGenerator<{ event: string; data: string }> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
    let cut: number;
    while ((cut = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      let event = 'message';
      const data: string[] = [];
      for (const line of raw.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (data.length) yield { event, data: data.join('\n') };
    }
  }
}

export function errorText(status: number, retryAfter: string | null, message?: string): string {
  if (status === 429) return `提问太频繁了，请${retryAfter ? ` ${retryAfter} 秒` : '稍'}后再试。`;
  if (status === 400) return message || '这个问题无法处理，请换个说法。';
  return '问答服务暂时不可用，请稍后再试。';
}

/** Streams one answer. Throws AskError with a Chinese message on HTTP, SSE or network errors. */
export async function ask(body: AskRequest, on: (e: AskEvent) => void, signal?: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${ASK.apiBase}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch {
    throw new AskError('无法连接推理核心，请检查网络后重试。', 0);
  }
  if (!res.ok) {
    let message: string | undefined;
    try {
      message = (await res.json())?.error?.message;
    } catch {
      /* ignore */
    }
    throw new AskError(errorText(res.status, res.headers.get('Retry-After'), message), res.status);
  }
  try {
    if ((res.headers.get('Content-Type') ?? '').includes('text/event-stream')) {
      for await (const { event, data } of sse(res)) {
        const payload = JSON.parse(data);
        if (event === 'error') throw new AskError(payload.message || errorText(500, null), 500);
        if (event === 'meta' || event === 'delta' || event === 'citations' || event === 'done') on({ event, data: payload } as AskEvent);
      }
    } else {
      // JSON fallback: replay it as events so the core still sparks per chunk.
      for (const e of toEvents((await res.json()) as AskResponse)) on(e);
    }
  } catch (e) {
    if (e instanceof AskError) throw e;
    throw new AskError('连接中断了，请重试。', 0);
  }
}

/** A full response as the event sequence the stream would have produced (6-character deltas). */
export function toEvents(a: AskResponse): AskEvent[] {
  return [
    { event: 'meta', data: { answer_id: a.answer_id, model: a.model } },
    ...(a.answer.match(/[\s\S]{1,6}/g) ?? []).map((text) => ({ event: 'delta' as const, data: { text } })),
    { event: 'citations', data: { citations: a.citations } },
    { event: 'done', data: { covered: a.covered, not_covered_reason: a.not_covered_reason ?? null, spoiler_applied: a.spoiler_applied } },
  ];
}
