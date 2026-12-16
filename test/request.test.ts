// docs: How request (src/core/request.mts) reports a network that will not connect: the same network_error and plain sentence whether fetch failed the way Node reports it (TypeError "fetch failed" with a coded cause) or the way Bun reports it (a TypeError that carries the code itself)
import { afterEach, describe, expect, it } from 'vitest';
import * as z from 'zod/v4';
import { request } from '../src/core/request.mts';
import { BASE, stubFetch } from './helpers/fetch.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const nodeFetchFailure = (code: string, message: string) => new TypeError('fetch failed', { cause: Object.assign(new Error(message), { code }) });
const bunFetchFailure = (code: string, message: string) => Object.assign(new TypeError(message), { code });

const SECURE_CONNECTION_SENTENCE = 'phantom could not make a secure connection to test.local (DEPTH_ZERO_SELF_SIGNED_CERT). A work network or a VPN can cause this. Try another network.';
const UNREACHABLE_SENTENCE = 'phantom could not reach test.local. Check that you are online, then try again.';

const FAILURES = [
  { runtime: 'Node', failure: nodeFetchFailure('DEPTH_ZERO_SELF_SIGNED_CERT', 'self-signed certificate'), sentence: SECURE_CONNECTION_SENTENCE },
  { runtime: 'Bun', failure: bunFetchFailure('DEPTH_ZERO_SELF_SIGNED_CERT', 'self signed certificate'), sentence: SECURE_CONNECTION_SENTENCE },
  { runtime: 'Node', failure: nodeFetchFailure('ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:443'), sentence: UNREACHABLE_SENTENCE },
  { runtime: 'Bun', failure: bunFetchFailure('ConnectionRefused', 'Unable to connect. Is the computer able to access the url?'), sentence: UNREACHABLE_SENTENCE },
  { runtime: 'Node', failure: nodeFetchFailure('ENOTFOUND', 'getaddrinfo ENOTFOUND test.local'), sentence: UNREACHABLE_SENTENCE },
  { runtime: 'Bun', failure: bunFetchFailure('ENOTFOUND', 'getaddrinfo ENOTFOUND test.local'), sentence: UNREACHABLE_SENTENCE },
];

describe('a network that will not connect', () => {
  it.each(FAILURES)('$runtime $failure.code gives network_error and a plain sentence', async ({ failure, sentence }) => {
    stubFetch(() => {
      throw failure;
    });
    await expect(request('GET', '/workspaces/ws_1', 'management-token', z.object({}), undefined, BASE)).rejects.toMatchObject({ code: 'network_error', message: sentence });
  });
});
