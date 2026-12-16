// docs: Proof that a request to Phantom's server always ends. With a server that never answers and fake time, for every deadline from 1 ms to 60 s the call is still pending one millisecond before it and has failed with the request_timeout sentence at it, the default is 30 s, no timer is left behind after a call ends, and a caller's own abort is passed on as that abort, not as a timeout
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CliError } from '../../src/core/errors.mts';
import { fetchAnswer, REQUEST_TIMEOUT_MS } from '../../src/core/request.mts';
import { json } from '../helpers/fetch.ts';

const realFetch = globalThis.fetch;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = realFetch;
});

function aServerThatNeverAnswersUntilAborted(): typeof fetch {
  return ((_url: string, init: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new DOMException('The operation was aborted.', 'AbortError')));
    })) as unknown as typeof fetch;
}

function watch(call: Promise<unknown>) {
  const watched: { settled: boolean; outcome?: { resolved: unknown } | { rejected: unknown } } = { settled: false };
  void call.then(
    (resolved) => Object.assign(watched, { settled: true, outcome: { resolved } }),
    (rejected: unknown) => Object.assign(watched, { settled: true, outcome: { rejected } }),
  );
  return watched;
}

const URL_UNDER_TEST = 'https://test.local/v1/workspaces/ws_1';

describe('request deadline', () => {
  it('is pending one millisecond before the deadline and has failed with request_timeout at it, for every deadline', async () => {
    globalThis.fetch = aServerThatNeverAnswersUntilAborted();
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 60_000 }), async (timeoutMs) => {
        const call = watch(fetchAnswer(URL_UNDER_TEST, {}, 'GET /workspaces/ws_1', timeoutMs));
        await vi.advanceTimersByTimeAsync(timeoutMs - 1);
        expect(call.settled, `still pending at ${timeoutMs - 1} ms`).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(call.settled, `failed at ${timeoutMs} ms`).toBe(true);
        const rejection = (call.outcome as { rejected: unknown }).rejected;
        expect(rejection).toBeInstanceOf(CliError);
        expect((rejection as CliError).code).toBe('request_timeout');
        expect((rejection as CliError).message).toMatch(/did not answer GET \/workspaces\/ws_1 within \d+ seconds/);
      }),
    );
  });

  it('defaults to 30 seconds', async () => {
    globalThis.fetch = aServerThatNeverAnswersUntilAborted();
    const call = watch(fetchAnswer(URL_UNDER_TEST, {}, 'GET /x'));
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    expect(call.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(call.settled).toBe(true);
    expect(REQUEST_TIMEOUT_MS).toBe(30_000);
  });

  it('leaves no timer behind once a call has answered or failed', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 60_000 }), fc.constantFrom('answers', 'refuses', 'breaks'), async (timeoutMs, behavior) => {
        globalThis.fetch = (async () => {
          if (behavior === 'breaks') throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
          return behavior === 'answers' ? json({ ok: true }) : json({ error: 'No.' }, 500);
        }) as typeof fetch;
        await fetchAnswer(URL_UNDER_TEST, {}, 'GET /x', timeoutMs).catch(() => undefined);
        expect(vi.getTimerCount()).toBe(0);
      }),
    );
  });

  it('passes a caller abort on as that abort, not as a timeout, and leaves no timer behind', async () => {
    globalThis.fetch = aServerThatNeverAnswersUntilAborted();
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 60_000 }), fc.integer({ min: 0, max: 59_999 }), async (timeoutMs, abortAfterMs) => {
        fc.pre(abortAfterMs < timeoutMs);
        const callerAbort = new AbortController();
        const reason = new Error('the caller gave up');
        const call = watch(fetchAnswer(URL_UNDER_TEST, { signal: callerAbort.signal }, 'GET /x', timeoutMs));
        await vi.advanceTimersByTimeAsync(abortAfterMs);
        callerAbort.abort(reason);
        await vi.advanceTimersByTimeAsync(0);
        expect(call.settled).toBe(true);
        expect((call.outcome as { rejected: unknown }).rejected).toBe(reason);
        expect(vi.getTimerCount()).toBe(0);
      }),
    );
  });
});
