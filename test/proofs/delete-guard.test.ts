// docs: Proof that the workspace is deleted only by phantom_delete_workspace and only when the name passed is exactly the workspace's own name. For any two names that differ, even by one space, a letter's case or a Unicode normalization form, no DELETE is sent and the agent gets an error it can read. For equal names exactly one DELETE reaches the workspace, and a repeat call deletes nothing more
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { closeAllAgents, connectAgent } from '../helpers/agent.ts';
import { cleanDirs } from '../helpers/env.ts';
import { workspaceThatRecordsRequests, workspaceServerModel, workspaceViewFixture, WORKSPACE_PATHNAME } from '../helpers/stand-in-workspace.ts';

const realFetch = globalThis.fetch;
afterEach(async () => {
  await closeAllAgents();
  globalThis.fetch = realFetch;
  cleanDirs();
});

const workspaceName = fc.string({ unit: 'binary', minLength: 1, maxLength: 20 });

const nearMissesOf = (name: string) => [
  `${name} `,
  ` ${name}`,
  `${name}${name}`,
  name.toUpperCase(),
  name.toLowerCase(),
  name.normalize('NFD'),
  name.normalize('NFC'),
  name.slice(0, -1),
  name.slice(1),
  `${name}\u200b`,
];

const aNameTheAgentMightPass = (actual: string) =>
  fc.oneof(workspaceName, fc.constant(actual), fc.constantFrom(...nearMissesOf(actual)));

const deletesOfTheWorkspace = (requests: { method: string; effectivePathname: string }[]) =>
  requests.filter((request) => request.method === 'DELETE' && request.effectivePathname === WORKSPACE_PATHNAME);

describe('workspace deletion guard', () => {
  it('sends a DELETE exactly when the supplied name is strictly equal to the workspace name', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(
        workspaceName.chain((actualName) => fc.tuple(fc.constant(actualName), aNameTheAgentMightPass(actualName))),
        async ([actualName, suppliedName]) => {
          stand.forgetRequests();
          stand.answerWith(workspaceServerModel(workspaceViewFixture({ name: actualName })).answer);
          const answer = await agent.callTool('phantom_delete_workspace', { name: suppliedName });
          const deletes = deletesOfTheWorkspace(stand.requests);
          if (suppliedName === actualName) {
            expect(deletes, `${JSON.stringify(actualName)} deleted by itself`).toHaveLength(1);
            expect(answer.isError).not.toBe(true);
          } else {
            expect(deletes, `${JSON.stringify(suppliedName)} must not delete ${JSON.stringify(actualName)}`).toEqual([]);
            expect(answer.isError).toBe(true);
            if (suppliedName !== '') expect(answer.content[0].text).toContain('nothing was deleted');
          }
        },
      ),
    );
  });

  it('reads the workspace once and deletes at most once, and the delete is the last request', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(workspaceName, async (name) => {
        stand.forgetRequests();
        stand.answerWith(workspaceServerModel(workspaceViewFixture({ name })).answer);
        await agent.callTool('phantom_delete_workspace', { name });
        expect(stand.requests.map((request) => `${request.method} ${request.effectivePathname}`)).toEqual([`GET ${WORKSPACE_PATHNAME}`, `DELETE ${WORKSPACE_PATHNAME}`]);
      }),
    );
  });

  it('is idempotent: once the workspace is gone, calling again sends no second DELETE and ends in the same state', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(workspaceName, async (name) => {
        stand.forgetRequests();
        const server = workspaceServerModel(workspaceViewFixture({ name }));
        stand.answerWith(server.answer);
        await agent.callTool('phantom_delete_workspace', { name });
        const stateAfterFirstCall = server.current();
        const secondAnswer = await agent.callTool('phantom_delete_workspace', { name });
        expect(deletesOfTheWorkspace(stand.requests)).toHaveLength(1);
        expect(secondAnswer.isError).toBe(true);
        expect(server.current()).toEqual(stateAfterFirstCall);
        expect(stateAfterFirstCall.workspaceExists).toBe(false);
      }),
    );
  });

  it('never deletes when the name is the empty string or is missing, which the schema refuses before any request', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    for (const args of [{ name: '' }, {}, { name: 5 }, { name: null }, { name: 'Connor', extra: true }]) {
      const reply = await agent.callToolAndKeepProtocolReply('phantom_delete_workspace', args);
      expect(JSON.stringify(reply), JSON.stringify(args)).toMatch(/isError|error/);
    }
    expect(stand.requests).toEqual([]);
  });
});
