// docs: Proof that the management token goes only where it belongs. Over generated calls to every tool, each request carries it as the Bearer credential and nowhere else, so it is not in the URL or the body, and no answer to the agent, success or error, contains it, whatever shape of body the server puts the token in and when the connection itself fails
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { closeAllAgents, connectAgent } from '../helpers/agent.ts';
import { callToolOnFreshAgent } from '../helpers/call-tool.ts';
import { cleanDirs } from '../helpers/env.ts';
import { json } from '../helpers/fetch.ts';
import { MANAGEMENT_TOKEN, workspaceThatRecordsRequests, type Answerer } from '../helpers/stand-in-workspace.ts';
import { anyToolCall } from '../helpers/tool-calls.ts';

const realFetch = globalThis.fetch;
afterEach(async () => {
  await closeAllAgents();
  globalThis.fetch = realFetch;
  cleanDirs();
});

const asEveryTextTheTokenCouldHideIn = (value: unknown) => [JSON.stringify(value), String(value), encodeURIComponent(JSON.stringify(value))];

describe('management token confinement', () => {
  it('is sent as the Bearer credential on every request and is absent from the URL and the body', async () => {
    const stand = workspaceThatRecordsRequests();
    await fc.assert(
      fc.asyncProperty(anyToolCall, async (call) => {
        await callToolOnFreshAgent(stand, call);
        for (const request of stand.requests) {
          expect(request.authorization, `${call.tool}`).toBe(`Bearer ${MANAGEMENT_TOKEN}`);
          expect(request.url).not.toContain(MANAGEMENT_TOKEN);
          expect(JSON.stringify(request.body ?? null)).not.toContain(MANAGEMENT_TOKEN);
        }
      }),
    );
  });

  it('is absent from every answer the agent receives, whatever shape of body the server puts the token in', async () => {
    const stand = workspaceThatRecordsRequests();
    const html = (status: number) => new Response(`<html>${MANAGEMENT_TOKEN}</html>`, { status, headers: { 'content-type': 'text/html' } });
    const serverBehaviors: Answerer[] = [
      () => json({ unexpected_field: MANAGEMENT_TOKEN, id: MANAGEMENT_TOKEN, name: MANAGEMENT_TOKEN, keys: MANAGEMENT_TOKEN, balance_usd: MANAGEMENT_TOKEN }),
      () => html(200),
      () => html(500),
      () => json({ error: [MANAGEMENT_TOKEN], detail: 5, code: MANAGEMENT_TOKEN }, 400),
      () => json({ error: { code: 5, message: [MANAGEMENT_TOKEN] } }, 409),
      () => json({ error: MANAGEMENT_TOKEN.length }, 400),
    ];
    await fc.assert(
      fc.asyncProperty(anyToolCall, fc.constantFrom(...serverBehaviors), async (call, serverBehavior) => {
        const answer = await callToolOnFreshAgent(stand, call, serverBehavior);
        for (const text of asEveryTextTheTokenCouldHideIn(answer)) expect(text, call.tool).not.toContain(MANAGEMENT_TOKEN);
      }),
    );
  });

  it('is absent from the answer when the connection itself fails', async () => {
    const stand = workspaceThatRecordsRequests();
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
    }) as typeof fetch;
    await fc.assert(
      fc.asyncProperty(anyToolCall, async (call) => {
        const agent = await connectAgent(stand.workspace);
        try {
          const answer = await agent.callTool(call.tool, call.args);
          for (const text of asEveryTextTheTokenCouldHideIn(answer)) expect(text, call.tool).not.toContain(MANAGEMENT_TOKEN);
        } finally {
          await agent.close();
        }
      }),
    );
  });
});
