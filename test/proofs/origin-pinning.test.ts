// docs: Proof that the management token goes only to the site that issued it. For any saved base URL and any configured PHANTOM_BASE_URL, built from schemes, look-alike and userinfo hosts, ports, paths and malformed text, a request is sent exactly when both are https and have the same origin, every request that is sent has the saved origin, and every other combination sends nothing and stops with a sentence
import fc from 'fast-check';
import * as z from 'zod/v4';
import { afterEach, describe, expect, it } from 'vitest';
import { saveManagementSession } from '../../src/agents/management-session.mts';
import { CliError } from '../../src/core/errors.mts';
import { DEFAULT_BASE_URL } from '../../src/core/request.mts';
import { workspaceClientFromSavedSession } from '../../src/mcp/workspace-client.mts';
import { cleanDirs, tenv } from '../helpers/env.ts';
import { json, stubFetch } from '../helpers/fetch.ts';
import { MANAGEMENT_TOKEN, WORKSPACE_ID } from '../helpers/stand-in-workspace.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  cleanDirs();
});

const scheme = fc.constantFrom('https', 'HTTPS', 'http', 'ftp');
const host = fc.constantFrom(
  'phantom.codes',
  'PHANTOM.CODES',
  'phantom.codes.',
  'phantom.codes:443',
  'phantom.codes:8443',
  'test.local',
  'evil.example',
  'phantom.codes@evil.example',
  'evil.example@phantom.codes',
  'phantom.codes%2eevil.example',
  'phantom。codes',
  '127.0.0.1',
  '[::1]',
  'localhost:3000',
);
const pathAndMore = fc.constantFrom('', '/', '/v1', '/v1/', '/v1?x=1', '/v1#frag', '/../v1', '//evil.example', '/v1/../..', '\\evil.example');
const malformed = fc.constantFrom('not a url', 'https://', '://x', ' https://phantom.codes/v1', 'https:phantom.codes', 'https:///phantom.codes', 'phantom.codes/v1');
const anyBaseUrl: fc.Arbitrary<string | undefined> = fc.oneof(
  { weight: 6, arbitrary: fc.tuple(scheme, host, pathAndMore).map(([chosenScheme, chosenHost, rest]) => `${chosenScheme}://${chosenHost}${rest}`) },
  { weight: 1, arbitrary: malformed },
  { weight: 1, arbitrary: fc.constantFrom(undefined, '') },
);

function httpsOriginOrNothing(baseUrl: string | undefined): string | undefined {
  try {
    const url = new URL(baseUrl || DEFAULT_BASE_URL);
    return url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

const pairOfBaseUrls = fc.oneof(fc.tuple(anyBaseUrl, anyBaseUrl), anyBaseUrl.map((baseUrl) => [baseUrl, baseUrl] as const));

const sameOriginPairs: [string, string | undefined][] = [
  ['https://phantom.codes/v1', undefined],
  ['https://phantom.codes/v1', ''],
  ['https://phantom.codes/v1', 'HTTPS://PHANTOM.CODES:443/other'],
  ['https://test.local', 'https://test.local/v1?x=1'],
];
const refusedPairs: [string, string | undefined][] = [
  ['https://phantom.codes/v1', 'https://phantom.codes@evil.example/v1'],
  ['https://phantom.codes/v1', 'https://phantom.codes:8443/v1'],
  ['https://phantom.codes/v1', 'http://phantom.codes/v1'],
  ['https://phantom.codes/v1', 'https://phantom.codes.evil.example/v1'],
  ['https://test.local', 'not a url'],
];

async function sendOneCall(savedBaseUrl: string | undefined, configuredBaseUrl: string | undefined) {
  const env = tenv();
  saveManagementSession(env, savedBaseUrl, { workspaceId: WORKSPACE_ID, managementToken: MANAGEMENT_TOKEN });
  const sent: { url: string; authorization: string | undefined }[] = [];
  stubFetch((url, init) => {
    sent.push({ url, authorization: (init.headers as Record<string, string>).Authorization });
    return json({});
  });
  let refusal: unknown;
  try {
    await workspaceClientFromSavedSession(env, configuredBaseUrl).call('GET', '', z.object({}));
  } catch (error) {
    refusal = error;
  }
  return { sent, refusal };
}

describe('origin pinning', () => {
  it('sends a request exactly when saved and configured URLs are both https with one origin, and then only to that origin', async () => {
    await fc.assert(
      fc.asyncProperty(
        pairOfBaseUrls.filter(([saved]) => httpsOriginOrNothing(saved) !== undefined),
        async ([savedBaseUrl, configuredBaseUrl]) => {
          const issuedBy = httpsOriginOrNothing(savedBaseUrl);
          const configuredOrigin = httpsOriginOrNothing(configuredBaseUrl);
          const { sent, refusal } = await sendOneCall(savedBaseUrl, configuredBaseUrl);
          const description = `saved ${savedBaseUrl} configured ${configuredBaseUrl}`;
          for (const request of sent) {
            expect(new URL(request.url).origin, description).toBe(issuedBy);
            expect(request.authorization, description).toBe(`Bearer ${MANAGEMENT_TOKEN}`);
          }
          if (configuredOrigin === issuedBy) {
            expect(sent, description).toHaveLength(1);
            expect(refusal, description).toBeUndefined();
          } else {
            expect(sent, description).toEqual([]);
            expect(refusal, description).toBeInstanceOf(CliError);
            expect((refusal as CliError).message, description).not.toBe('');
          }
        },
      ),
      { examples: [...sameOriginPairs, ...refusedPairs].map((pair) => [pair] as [typeof pair]) },
    );
  });

  it.each(sameOriginPairs)('an issuer of %s and a configured %s are the same origin, so the call goes through', async (saved, configured) => {
    const { sent, refusal } = await sendOneCall(saved, configured);
    expect(refusal).toBeUndefined();
    expect(sent).toHaveLength(1);
  });

  it.each(refusedPairs)('an issuer of %s and a configured %s are different origins, so nothing is sent', async (saved, configured) => {
    const { sent, refusal } = await sendOneCall(saved, configured);
    expect(sent).toEqual([]);
    expect(refusal).toBeInstanceOf(CliError);
  });

  it('refuses to save a session for a base URL that is not https, so no such session can exist to be sent anywhere', () => {
    fc.assert(
      fc.property(anyBaseUrl, (baseUrl) => {
        const savable = httpsOriginOrNothing(baseUrl) !== undefined;
        const save = () => saveManagementSession(tenv(), baseUrl, { workspaceId: WORKSPACE_ID, managementToken: MANAGEMENT_TOKEN });
        if (savable) expect(save, String(baseUrl)).not.toThrow();
        else expect(save, String(baseUrl)).toThrow(CliError);
      }),
    );
  });
});
