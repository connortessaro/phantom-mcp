// docs: Proof that each tool's annotations tell the truth, because a client decides from them whether to ask the person first. Over generated calls, a tool marked read-only sends only GET, only a tool marked destructive may send DELETE or rotate a key, and a tool marked idempotent sends the same requests when called twice
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { closeAllAgents, connectAgent, type ListedTool } from '../helpers/agent.ts';
import { callToolOnFreshAgent } from '../helpers/call-tool.ts';
import { cleanDirs } from '../helpers/env.ts';
import { standInWorkspace, WORKSPACE_PATHNAME } from '../helpers/stand-in-workspace.ts';
import { anyToolCall, TOOL_NAMES } from '../helpers/tool-calls.ts';

const realFetch = globalThis.fetch;
afterEach(async () => {
  await closeAllAgents();
  globalThis.fetch = realFetch;
  cleanDirs();
});

const ANNOTATION_HINTS = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'] as const;

async function annotationsOfEveryTool() {
  const stand = standInWorkspace();
  const agent = await connectAgent(stand.workspace);
  const listed: ListedTool[] = await agent.listTools();
  return new Map(listed.map((tool) => [tool.name, tool.annotations ?? {}]));
}

const keySecretRoute = new RegExp(`^${WORKSPACE_PATHNAME}/keys/[^/]+$`);

describe('annotation soundness', () => {
  it('every tool states all four hints as booleans, and none of them reaches outside the workspace', async () => {
    const annotations = await annotationsOfEveryTool();
    expect([...annotations.keys()].sort()).toEqual([...TOOL_NAMES].sort());
    for (const [tool, hints] of annotations) {
      for (const hint of ANNOTATION_HINTS) expect(typeof hints[hint], `${tool} ${hint}`).toBe('boolean');
      expect(hints.openWorldHint, tool).toBe(false);
      if (hints.readOnlyHint) expect(hints.destructiveHint, `${tool} read-only yet destructive`).toBe(false);
    }
  });

  it('a read-only tool sends only GET requests', async () => {
    const annotations = await annotationsOfEveryTool();
    const stand = standInWorkspace();
    await fc.assert(
      fc.asyncProperty(anyToolCall, async (call) => {
        await callToolOnFreshAgent(stand, call);
        if (annotations.get(call.tool)?.readOnlyHint) {
          expect(stand.requests.map((request) => request.method), call.tool).toEqual(stand.requests.map(() => 'GET'));
        }
      }),
    );
  });

  it('a tool that is not marked destructive never sends DELETE and never replaces a key secret', async () => {
    const annotations = await annotationsOfEveryTool();
    const stand = standInWorkspace();
    await fc.assert(
      fc.asyncProperty(anyToolCall, async (call) => {
        await callToolOnFreshAgent(stand, call);
        if (annotations.get(call.tool)?.destructiveHint === false) {
          for (const request of stand.requests) {
            expect(request.method, call.tool).not.toBe('DELETE');
            expect(request.method === 'POST' && keySecretRoute.test(request.effectivePathname), `${call.tool} rotates a key`).toBe(false);
          }
        }
      }),
    );
  });

  it('a tool marked idempotent sends the same requests the second time as the first', async () => {
    const annotations = await annotationsOfEveryTool();
    const stand = standInWorkspace();
    const comparable = () => stand.requests.map(({ method, url, body }) => ({ method, url, body }));
    await fc.assert(
      fc.asyncProperty(anyToolCall, async (call) => {
        fc.pre(annotations.get(call.tool)?.idempotentHint === true);
        await callToolOnFreshAgent(stand, call);
        const firstTime = comparable();
        await callToolOnFreshAgent(stand, call);
        expect(comparable(), call.tool).toEqual(firstTime);
      }),
    );
  });
});
