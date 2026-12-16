// docs: Proof that a tool only sends the requests its own purpose needs. Over generated calls to every tool, with ids built to break out of a URL (".", "..", percent-encoded dots, slashes, "?", "#", lone surrogates), each request is checked as fetch normalizes it, because ".." is resolved before anything leaves the machine. An id stays one path segment and decodes back to itself, a well-formed id that is not a dot segment always reaches the server, and no tool can reach the workspace or another tool's route through an id
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { closeAllAgents, connectAgent } from '../helpers/agent.ts';
import { callToolOnFreshAgent } from '../helpers/call-tool.ts';
import { cleanDirs } from '../helpers/env.ts';
import { workspaceThatRecordsRequests, WORKSPACE_PATHNAME, type RecordedRequest } from '../helpers/stand-in-workspace.ts';
import { adversarialIdentifier, anyToolCall, DOT_SEGMENT_SPELLINGS, TOOL_NAMES, type ToolName } from '../helpers/tool-calls.ts';

const realFetch = globalThis.fetch;
afterEach(async () => {
  await closeAllAgents();
  globalThis.fetch = realFetch;
  cleanDirs();
});

type Route = { method: string; pathname: RegExp };

const workspaceItself = new RegExp(`^${WORKSPACE_PATHNAME}$`);
const READS_THE_WORKSPACE: Route = { method: 'GET', pathname: workspaceItself };
const DELETES_THE_WORKSPACE: Route = { method: 'DELETE', pathname: workspaceItself };
const oneKey = new RegExp(`^${WORKSPACE_PATHNAME}/keys/[^/]+$`);
const oneAccess = new RegExp(`^${WORKSPACE_PATHNAME}/access/[^/]+$`);

const ROUTES_EACH_TOOL_MAY_USE: Record<ToolName, Route[]> = {
  phantom_get_balance: [READS_THE_WORKSPACE],
  phantom_list_keys: [READS_THE_WORKSPACE],
  phantom_list_recent_usage: [READS_THE_WORKSPACE],
  phantom_list_management_access: [READS_THE_WORKSPACE],
  phantom_create_key: [{ method: 'POST', pathname: new RegExp(`^${WORKSPACE_PATHNAME}/keys$`) }],
  phantom_update_key_controls: [{ method: 'PATCH', pathname: oneKey }],
  phantom_rotate_key: [{ method: 'POST', pathname: oneKey }],
  phantom_revoke_key: [{ method: 'DELETE', pathname: oneKey }],
  phantom_get_spend: [{ method: 'GET', pathname: new RegExp(`^${WORKSPACE_PATHNAME}/spend$`) }],
  phantom_get_billing_link: [
    { method: 'POST', pathname: new RegExp(`^${WORKSPACE_PATHNAME}/billing/start$`) },
    { method: 'POST', pathname: new RegExp(`^${WORKSPACE_PATHNAME}/billing/portal$`) },
  ],
  phantom_revoke_management_access: [READS_THE_WORKSPACE, { method: 'DELETE', pathname: oneAccess }],
  phantom_delete_workspace: [READS_THE_WORKSPACE, DELETES_THE_WORKSPACE],
};

const isOneOfTheToolsOwnRoutes = (tool: ToolName, request: RecordedRequest) =>
  ROUTES_EACH_TOOL_MAY_USE[tool].some((route) => route.method === request.method && route.pathname.test(request.effectivePathname));

const lastPathSegment = (request: RecordedRequest) => request.effectivePathname.slice(request.effectivePathname.lastIndexOf('/') + 1);

const TOOLS_THAT_PUT_A_KEY_ID_IN_THE_PATH = ['phantom_update_key_controls', 'phantom_rotate_key', 'phantom_revoke_key'] as const;

const aWellFormedIdentifierThatIsNotADotSegment = fc
  .oneof(fc.string({ unit: 'binary', minLength: 1, maxLength: 24 }), fc.constantFrom('a..b', '.a', 'a.', '...', '....', '..%2f', '.. ', ' ..', '..a', '%2e%2e%2e'))
  .filter((identifier) => !DOT_SEGMENT_SPELLINGS.includes(identifier));

const callWithKeyId = (tool: (typeof TOOLS_THAT_PUT_A_KEY_ID_IN_THE_PATH)[number], key_id: string) => ({
  tool,
  args: tool === 'phantom_update_key_controls' ? { key_id, name: 'renamed' } : { key_id },
  listedAccessIds: [],
});

describe('every tool is covered by these proofs', () => {
  it('registers exactly the tools the proofs know, so a new tool cannot ship unproven', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    expect((await agent.listTools()).map((tool) => tool.name).sort()).toEqual([...TOOL_NAMES].sort());
  });
});

describe('route confinement', () => {
  it('no tool, given any arguments, sends a request outside the routes of its own purpose', async () => {
    const stand = workspaceThatRecordsRequests();
    await fc.assert(
      fc.asyncProperty(anyToolCall, async (call) => {
        await callToolOnFreshAgent(stand, call);
        for (const request of stand.requests) {
          expect(isOneOfTheToolsOwnRoutes(call.tool, request), `${call.tool} sent ${request.method} ${request.effectivePathname}`).toBe(true);
        }
      }),
      { examples: [[{ tool: 'phantom_revoke_key', args: { key_id: '..' }, listedAccessIds: [] }]] },
    );
  });

  it('an id from the agent stays one path segment and decodes back to the id it was', async () => {
    const stand = workspaceThatRecordsRequests();
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...TOOLS_THAT_PUT_A_KEY_ID_IN_THE_PATH), adversarialIdentifier, async (tool, keyId) => {
        await callToolOnFreshAgent(stand, callWithKeyId(tool, keyId));
        for (const request of stand.requests) {
          expect(decodeURIComponent(lastPathSegment(request)), `${tool} with key_id ${JSON.stringify(keyId)}`).toBe(keyId);
        }
      }),
    );
  });

  it('a well-formed id that is not a dot segment always reaches the server, so no valid id is refused', async () => {
    const stand = workspaceThatRecordsRequests();
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...TOOLS_THAT_PUT_A_KEY_ID_IN_THE_PATH), aWellFormedIdentifierThatIsNotADotSegment, async (tool, keyId) => {
        await callToolOnFreshAgent(stand, callWithKeyId(tool, keyId));
        expect(stand.requests.map((request) => request.method), `${tool} with key_id ${JSON.stringify(keyId)}`).toHaveLength(1);
      }),
    );
  });
});

describe('counterexamples the proofs found, kept as regressions', () => {
  it.each(DOT_SEGMENT_SPELLINGS.slice(0, 2))('a key id of %s would have walked up out of /keys, so no request is sent and the agent is told why', async (dotSegment) => {
    const stand = workspaceThatRecordsRequests();
    for (const tool of TOOLS_THAT_PUT_A_KEY_ID_IN_THE_PATH) {
      const answer = await callToolOnFreshAgent(stand, callWithKeyId(tool, dotSegment));
      expect(answer.isError, tool).toBe(true);
      expect(answer.content[0].text, tool).toContain('would send the request to another path');
      expect(stand.requests, tool).toEqual([]);
    }
  });

  it('revoking a key with the id ".." cannot delete the workspace, which only phantom_delete_workspace may do after its name check', async () => {
    const stand = workspaceThatRecordsRequests();
    await callToolOnFreshAgent(stand, callWithKeyId('phantom_revoke_key', '..'));
    expect(stand.requests.filter((request) => request.method === 'DELETE' && workspaceItself.test(request.effectivePathname))).toEqual([]);
  });

  it('a management access listed under the id ".." is not revoked through the workspace route', async () => {
    const stand = workspaceThatRecordsRequests();
    const answer = await callToolOnFreshAgent(stand, { tool: 'phantom_revoke_management_access', args: { access_id: '..' }, listedAccessIds: ['..'] });
    expect(answer.isError).toBe(true);
    expect(stand.requests.filter((request) => request.method === 'DELETE')).toEqual([]);
  });
});
