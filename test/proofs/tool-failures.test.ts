// docs: Proof that a failure never reaches the agent as a protocol error. Whatever the workspace client throws, an Error with any message, a PhantomApiError, a CliError, a bare string, number or object, the tool answers with isError and one text block the agent can read; a lone surrogate in an id, which encodeURIComponent refuses, is such a failure too and sends nothing
import { inspect } from 'node:util';
import fc from 'fast-check';
import * as z from 'zod/v4';
import { afterEach, describe, expect, it } from 'vitest';
import { CliError, PhantomApiError } from '../../src/core/errors.mts';
import type { WorkspaceClient } from '../../src/mcp/workspace-client.mts';
import { closeAllAgents, connectAgent } from '../helpers/agent.ts';
import { cleanDirs } from '../helpers/env.ts';
import { standInWorkspace } from '../helpers/stand-in-workspace.ts';
import { anyUtf16String, TOOL_NAMES, type ToolName } from '../helpers/tool-calls.ts';

const realFetch = globalThis.fetch;
afterEach(async () => {
  await closeAllAgents();
  globalThis.fetch = realFetch;
  cleanDirs();
});

const aMessageOftenBlank = fc.oneof(fc.constantFrom('', ' ', '\n'), fc.string({ unit: 'binary', maxLength: 30 }));

const anythingThatCanBeThrown: fc.Arbitrary<unknown> = fc.oneof(
  aMessageOftenBlank.map((message) => new Error(message)),
  aMessageOftenBlank.map((message) => new TypeError(message)),
  fc.tuple(fc.integer({ min: 100, max: 599 }), fc.string({ maxLength: 8 }), aMessageOftenBlank).map(([status, code, message]) => new PhantomApiError(status, code, message)),
  fc.tuple(aMessageOftenBlank, fc.string({ maxLength: 8 })).map(([message, code]) => new CliError(message, code)),
  fc.string(),
  fc.double(),
  fc.boolean(),
  fc.bigInt(),
  fc.constantFrom(null, undefined, {}, [], Symbol('thrown')),
  fc.dictionary(fc.string({ maxLength: 4 }), fc.jsonValue(), { maxKeys: 3 }),
);

const argumentsThatPassTheSchema: Record<ToolName, Record<string, unknown>> = {
  phantom_get_balance: {},
  phantom_list_keys: {},
  phantom_create_key: { name: 'My laptop', limit_usd: 5 },
  phantom_update_key_controls: { key_id: 'key_laptop', name: 'renamed' },
  phantom_rotate_key: { key_id: 'key_laptop' },
  phantom_revoke_key: { key_id: 'key_laptop' },
  phantom_get_spend: { from: '2026-12-01', to: '2026-12-15' },
  phantom_list_recent_usage: { limit: 5 },
  phantom_get_billing_link: { purpose: 'manage_billing' },
  phantom_list_management_access: {},
  phantom_revoke_management_access: { access_id: 'acc_device' },
  phantom_delete_workspace: { name: 'Connor' },
};

describe('a failure is an answer, never a protocol error', () => {
  it('every tool turns anything its workspace client throws into one readable error text', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...TOOL_NAMES), anythingThatCanBeThrown, async (tool, thrown) => {
        const workspaceThatAlwaysThrows: WorkspaceClient = {
          call: <Answer>(_method: string, _path: string, _schema: z.ZodType<Answer>) => Promise.reject(thrown),
        };
        const agent = await connectAgent(workspaceThatAlwaysThrows);
        try {
          const reply = await agent.callToolAndKeepProtocolReply(tool, argumentsThatPassTheSchema[tool]);
          const description = `${tool} threw ${inspect(thrown)}`;
          expect(reply.error, description).toBeUndefined();
          const answer = reply.result as { isError?: boolean; content: { type: string; text: string }[] };
          expect(answer.isError, description).toBe(true);
          expect(answer.content, description).toHaveLength(1);
          expect(answer.content[0].type, description).toBe('text');
          expect(answer.content[0].text.trim(), description).not.toBe('');
        } finally {
          await agent.close();
        }
      }),
    );
  });

  it('keeps the sentence of a thrown Error that has one', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...TOOL_NAMES), fc.string({ unit: 'binary', minLength: 1, maxLength: 30 }).filter((message) => message.trim() !== ''), async (tool, message) => {
        const agent = await connectAgent({ call: () => Promise.reject(new Error(message)) });
        const answer = await agent.callTool(tool, argumentsThatPassTheSchema[tool]);
        expect(answer.content[0].text).toBe(message);
        await agent.close();
      }),
    );
  });

  it('an id with a lone surrogate, which cannot be put in a URL, is refused as an error answer and sends nothing', async () => {
    const stand = standInWorkspace();
    const agent = await connectAgent(stand.workspace);
    const aLoneSurrogate = fc.constantFrom('\ud800', '\udbff', '\udc00', '\udfff');
    await fc.assert(
      fc.asyncProperty(fc.constantFrom('phantom_update_key_controls', 'phantom_rotate_key', 'phantom_revoke_key'), aLoneSurrogate, anyUtf16String, async (tool, surrogate, around) => {
        stand.forgetRequests();
        const keyId = `${around.replace(/[\ud800-\udfff]/g, '')}${surrogate}`;
        const answer = await agent.callTool(tool, { key_id: keyId, ...(tool === 'phantom_update_key_controls' ? { name: 'renamed' } : {}) });
        expect(answer.isError, tool).toBe(true);
        expect(answer.content[0].text.trim()).not.toBe('');
        expect(stand.requests).toEqual([]);
      }),
    );
  });

  it('refuses arguments the schema does not allow, without a request, as an answer the agent can read', async () => {
    const stand = standInWorkspace();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...TOOL_NAMES), fc.dictionary(fc.string({ minLength: 1, maxLength: 6 }), fc.jsonValue(), { minKeys: 1, maxKeys: 3 }), async (tool, junk) => {
        const sendsOnlyKnownArguments = Object.keys(argumentsThatPassTheSchema[tool]);
        fc.pre(Object.keys(junk).some((name) => !sendsOnlyKnownArguments.includes(name)));
        stand.forgetRequests();
        const reply = await agent.callToolAndKeepProtocolReply(tool, junk);
        const answer = reply.result as { isError?: boolean } | undefined;
        expect(reply.error === undefined && answer?.isError === true, `${tool} ${JSON.stringify(junk)}`).toBe(true);
        expect(stand.requests).toEqual([]);
      }),
    );
  });
});
