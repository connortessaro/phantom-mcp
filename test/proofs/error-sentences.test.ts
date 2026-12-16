// docs: Proof about what comes back from Phantom's server. For every status and every shape of JSON body, apiError and answerError give a PhantomApiError that keeps the status and has a sentence that is not blank and a code that is not empty. request resolves exactly for a 2xx JSON body the schema accepts, returns the schema's own parse of it, and otherwise rejects with a PhantomApiError that does not echo any value from the body. The network sentence always names the host
import fc from 'fast-check';
import * as z from 'zod/v4';
import { afterEach, describe, expect, it } from 'vitest';
import { PhantomApiError } from '../../src/core/errors.mts';
import { answerError, apiError, explainNetworkError, request, type Answer } from '../../src/core/request.mts';
import { cleanDirs } from '../helpers/env.ts';
import { BASE, stubFetch } from '../helpers/fetch.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  cleanDirs();
});

const anyStatus = fc.integer({ min: 100, max: 599 });
const statusAResponseCanCarryABodyWith = fc.integer({ min: 200, max: 599 }).filter((status) => ![204, 205, 304].includes(status));
const aStringOftenBlank = fc.oneof(fc.constantFrom('', ' ', '\n', '\t '), fc.string({ unit: 'binary', maxLength: 12 }), fc.constantFrom('invalid_key', 'rate_limited', 'Not found.'));

const aBodyInTheShapesServersUse = fc.oneof(
  fc.jsonValue(),
  fc.record(
    {
      error: fc.oneof(aStringOftenBlank, fc.record({ code: aStringOftenBlank, message: aStringOftenBlank }, { requiredKeys: [] }), fc.jsonValue()),
      detail: fc.oneof(aStringOftenBlank, fc.jsonValue()),
      code: fc.oneof(aStringOftenBlank, fc.jsonValue()),
    },
    { requiredKeys: [] },
  ),
);

const SECRET_MARKER = 'value-from-the-body-that-must-not-be-echoed';
const withEveryStringReplacedByTheMarker = (value: unknown): unknown => JSON.parse(JSON.stringify(value), (_key, leaf) => (typeof leaf === 'string' ? SECRET_MARKER : leaf));

const KeyCountSchema = z.object({ keys: z.number(), label: z.string() });

describe('error answers become sentences', () => {
  it('apiError keeps the status and always yields a readable message and a code', () => {
    fc.assert(
      fc.property(anyStatus, aBodyInTheShapesServersUse, (status, body) => {
        const error = apiError(status, body);
        expect(error).toBeInstanceOf(PhantomApiError);
        expect(error.status).toBe(status);
        expect(error.message.trim(), JSON.stringify(body)).not.toBe('');
        expect(error.code, JSON.stringify(body)).not.toBe('');
      }),
      { examples: [[500, { error: { message: '' } }], [500, { error: '' }], [500, { detail: '' }], [500, { error: { code: '' } }], [500, { error: ' ' }], [500, { detail: ' ', code: '' }]] },
    );
  });

  it('apiError passes the server sentence through when it has one', () => {
    fc.assert(
      fc.property(anyStatus, fc.string({ unit: 'binary', minLength: 1, maxLength: 40 }).filter((sentence) => sentence.trim() !== ''), (status, sentence) => {
        expect(apiError(status, { error: { message: sentence } }).message).toBe(sentence);
        expect(apiError(status, { error: 'x', detail: sentence }).message).toBe(sentence);
        expect(apiError(status, { detail: sentence }).message).toBe(sentence);
      }),
    );
  });

  it('answerError gives a readable message and code for JSON, empty and non-JSON answers alike, naming the status when the server did not', () => {
    const anAnswer: fc.Arbitrary<Answer> = fc.oneof(
      aBodyInTheShapesServersUse.map((json) => ({ json, kind: 'json' as const, contentType: 'application/json' })),
      fc.constantFrom<Answer>({ json: {}, kind: 'empty', contentType: '' }, { json: {}, kind: 'text', contentType: 'text/html' }),
    );
    fc.assert(
      fc.property(anyStatus, anAnswer, (status, answer) => {
        const error = answerError(status, answer);
        expect(error.status).toBe(status);
        expect(error.message.trim()).not.toBe('');
        expect(error.code).not.toBe('');
        if (answer.kind !== 'json') expect(error.message).toContain(`HTTP ${status}`);
      }),
    );
  });

  it('request resolves exactly for a 2xx JSON body the schema accepts, and returns the schema parse of it', async () => {
    const aBodyThatMayOrMayNotFit = fc.oneof(
      fc.record({ keys: fc.double({ noNaN: true, noDefaultInfinity: true }), label: fc.string({ unit: 'binary', maxLength: 8 }), extra: fc.jsonValue() }, { requiredKeys: ['keys', 'label'] }),
      fc.jsonValue(),
    );
    const aBodyAsText = fc.oneof(aBodyThatMayOrMayNotFit.map((body) => JSON.stringify(body)), fc.constantFrom('', '  ', 'not json', '<html>oops</html>'));
    await fc.assert(
      fc.asyncProperty(statusAResponseCanCarryABodyWith, aBodyAsText, async (status, bodyText) => {
        stubFetch(() => new Response(bodyText, { status, headers: { 'content-type': 'application/json' } }));
        const outcome = await request('GET', '/anything', 'key', KeyCountSchema, undefined, BASE).then(
          (parsed) => ({ resolved: parsed }),
          (error: unknown) => ({ rejected: error }),
        );
        let parsedBody: unknown;
        try {
          parsedBody = JSON.parse(bodyText);
        } catch {
          parsedBody = undefined;
        }
        const schemaParse = bodyText.trim() === '' ? undefined : KeyCountSchema.safeParse(parsedBody);
        const shouldResolve = status < 300 && schemaParse?.success === true;
        if (shouldResolve) {
          expect(outcome).toEqual({ resolved: schemaParse.data });
        } else {
          expect('rejected' in outcome, `${status} ${bodyText}`).toBe(true);
          const rejection = (outcome as { rejected: unknown }).rejected;
          expect(rejection).toBeInstanceOf(PhantomApiError);
          expect((rejection as PhantomApiError).status).toBe(status);
          expect((rejection as PhantomApiError).message.trim()).not.toBe('');
          expect((rejection as PhantomApiError).code).not.toBe('');
        }
      }),
    );
  });

  it('request never echoes a value from a body it did not accept', async () => {
    await fc.assert(
      fc.asyncProperty(statusAResponseCanCarryABodyWith, fc.jsonValue().map(withEveryStringReplacedByTheMarker), async (status, body) => {
        fc.pre(status < 300 || typeof body !== 'object' || body === null || !('error' in body || 'detail' in body));
        stubFetch(() => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
        const failure = await request('GET', '/anything', 'key', KeyCountSchema, undefined, BASE).catch((error: unknown) => error);
        if (failure instanceof PhantomApiError) expect(`${failure.message} ${failure.code}`).not.toContain(SECRET_MARKER);
      }),
    );
  });

  it('a network failure sentence always names the host and never prints undefined or an object', () => {
    const aCauseCode = fc.oneof(fc.constantFrom('ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'CERT_HAS_EXPIRED', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'), fc.stringMatching(/^[A-Z_]{1,12}$/), fc.constant(undefined));
    const aCauseMessage = fc.oneof(fc.constant(undefined), fc.constant(''), fc.stringMatching(/^[a-z ]{1,20}$/));
    const aHost = fc.stringMatching(/^[a-z]{1,10}(\.[a-z]{2,6}){1,2}$/);
    fc.assert(
      fc.property(aCauseCode, aCauseMessage, aHost, (code, message, host) => {
        const sentence = explainNetworkError(new TypeError('fetch failed', { cause: { code, message } }), host);
        expect(sentence).not.toBeNull();
        expect(sentence).toContain(host);
        expect(sentence).not.toMatch(/undefined|\[object/);
      }),
    );
  });

  it('a failure that is not a fetch TypeError is not explained as a network problem', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.integer(), fc.constant(null), fc.constant(undefined), fc.constant(new Error('fetch failed')), fc.constant(new RangeError('x'))), (thrown) => {
        expect(explainNetworkError(thrown)).toBeNull();
      }),
    );
  });

  it('a TypeError that is not "fetch failed" and has no code is not explained as a network problem', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 20 }).filter((message) => message !== 'fetch failed'), (message) => {
        expect(explainNetworkError(new TypeError(message))).toBeNull();
      }),
    );
  });
});
