// docs: Proof about management access. phantom_list_management_access shows every access the workspace lists, minus browser sessions when the workspace belongs to a Phantom account, in the server's order. phantom_revoke_management_access sends a DELETE exactly when the id is in that workspace's own list and is not a browser session of an account workspace, and otherwise sends none and tells the agent why
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceAccessView } from '../../src/mcp/workspace-client.mts';
import { closeAllAgents, connectAgent } from '../helpers/agent.ts';
import { cleanDirs } from '../helpers/env.ts';
import { workspaceThatRecordsRequests, workspaceServerModel, workspaceViewFixture, WORKSPACE_PATHNAME } from '../helpers/stand-in-workspace.ts';

const realFetch = globalThis.fetch;
afterEach(async () => {
  await closeAllAgents();
  globalThis.fetch = realFetch;
  cleanDirs();
});

const anAccessKind = fc.constantFrom('device', 'session', 'recovery');

const aWorkspaceWithSomeAccess = fc.record({
  account_linked: fc.boolean(),
  kinds: fc.array(anAccessKind, { maxLength: 6 }),
});

const accessListedFor = (kinds: string[]): WorkspaceAccessView[] =>
  kinds.map((kind, position) => ({ id: `acc_${position}`, kind, expires_at: position % 2 ? null : '2027-01-01T00:00:00Z', created_at: `2026-12-0${position + 1}T00:00:00Z` }));

const deletesOfAccess = (requests: { method: string; effectivePathname: string }[]) =>
  requests.filter((request) => request.method === 'DELETE' && request.effectivePathname.startsWith(`${WORKSPACE_PATHNAME}/access/`));

describe('management access', () => {
  it('lists every access the server lists, in its order, without browser sessions on an account workspace', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(aWorkspaceWithSomeAccess, async ({ account_linked, kinds }) => {
        const access = accessListedFor(kinds);
        stand.answerWith(workspaceServerModel(workspaceViewFixture({ account_linked, access })).answer);
        const answer = await agent.callTool('phantom_list_management_access');
        const shown = access.filter((entry) => !(account_linked && entry.kind === 'session'));
        expect(answer.structuredContent).toEqual({
          access: shown.map((entry) => ({ access_id: entry.id, kind: entry.kind, created_at: entry.created_at, expires_at: entry.expires_at })),
        });
      }),
    );
  });

  it('revokes exactly the ids that are listed and are not a browser session of an account workspace', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(aWorkspaceWithSomeAccess, fc.nat({ max: 8 }), async ({ account_linked, kinds }, chosenPosition) => {
        stand.forgetRequests();
        const access = accessListedFor(kinds);
        const server = workspaceServerModel(workspaceViewFixture({ account_linked, access }));
        stand.answerWith(server.answer);
        const accessId = `acc_${chosenPosition}`;
        const listed = access.find((entry) => entry.id === accessId);
        const answer = await agent.callTool('phantom_revoke_management_access', { access_id: accessId });
        const mayBeRevoked = listed !== undefined && !(account_linked && listed.kind === 'session');
        const description = `${accessId} among ${kinds.join(',')} account_linked ${account_linked}`;
        if (mayBeRevoked) {
          expect(deletesOfAccess(stand.requests), description).toHaveLength(1);
          expect(answer.isError, description).not.toBe(true);
          expect(server.current().view.access.map((entry) => entry.id), description).toEqual(access.filter((entry) => entry.id !== accessId).map((entry) => entry.id));
        } else {
          expect(deletesOfAccess(stand.requests), description).toEqual([]);
          expect(answer.isError, description).toBe(true);
          expect(server.current().view.access, description).toEqual(access);
        }
      }),
    );
  });

  it('revoking the same access twice deletes it once, and the second answer is an error', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    const server = workspaceServerModel(workspaceViewFixture({ account_linked: false, access: accessListedFor(['device', 'device']) }));
    stand.answerWith(server.answer);
    const first = await agent.callTool('phantom_revoke_management_access', { access_id: 'acc_0' });
    const stateAfterFirst = server.current();
    const second = await agent.callTool('phantom_revoke_management_access', { access_id: 'acc_0' });
    expect(first.isError).not.toBe(true);
    expect(second.isError).toBe(true);
    expect(deletesOfAccess(stand.requests)).toHaveLength(1);
    expect(server.current()).toEqual(stateAfterFirst);
  });
});
