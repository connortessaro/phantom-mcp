import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createPhantomMcpServer } from '../../src/mcp/tools.mts';
import type { WorkspaceClient } from '../../src/mcp/workspace-client.mts';

export type ToolAnswer = { content: { type: string; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
export type ListedTool = { name: string; description?: string; annotations?: Record<string, boolean> };

const openAgentClosers: Array<() => Promise<void>> = [];

export async function closeAllAgents(): Promise<void> {
  for (const close of openAgentClosers.splice(0)) await close();
}

export async function connectAgent(workspace: WorkspaceClient) {
  const [agentSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createPhantomMcpServer(workspace);
  await server.connect(serverSide);
  const waiting = new Map<number, (message: { result?: unknown; error?: unknown }) => void>();
  agentSide.onmessage = (message) => {
    const reply = message as { id?: number; result?: unknown; error?: unknown };
    if (typeof reply.id === 'number') waiting.get(reply.id)?.(reply);
  };
  await agentSide.start();
  let nextId = 1;
  const ask = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<{ result?: unknown; error?: unknown }>((resolve) => {
      const id = nextId++;
      waiting.set(id, resolve);
      void agentSide.send({ jsonrpc: '2.0', id, method, params });
    });
  await ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test-agent', version: '1.0.0' } });
  await agentSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= agentSide.close());
  openAgentClosers.push(close);
  return {
    close,
    listTools: async () => ((await ask('tools/list')).result as { tools: ListedTool[] }).tools,
    callTool: async (name: string, args: Record<string, unknown> = {}) => {
      const reply = await ask('tools/call', { name, arguments: args });
      return reply.result as ToolAnswer;
    },
    callToolAndKeepProtocolReply: (name: string, args: Record<string, unknown> = {}) => ask('tools/call', { name, arguments: args }),
  };
}
