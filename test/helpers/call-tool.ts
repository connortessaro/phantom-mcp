import { connectAgent } from './agent.ts';
import { answerLikeTheServer, workspaceViewFixture, type Answerer, type workspaceThatRecordsRequests } from './stand-in-workspace.ts';
import type { ToolCall } from './tool-calls.ts';

const listedAsDeviceAccess = (accessIds: string[]) => accessIds.map((id) => ({ id, kind: 'device', expires_at: null, created_at: '2026-12-01T00:00:00Z' }));

export async function callToolOnFreshAgent(stand: ReturnType<typeof workspaceThatRecordsRequests>, { tool, args, listedAccessIds }: ToolCall, answerer?: Answerer) {
  stand.forgetRequests();
  stand.answerWith(answerer ?? answerLikeTheServer(workspaceViewFixture({ access: listedAsDeviceAccess(listedAccessIds) })));
  const agent = await connectAgent(stand.workspace);
  try {
    return await agent.callTool(tool, args);
  } finally {
    await agent.close();
  }
}
