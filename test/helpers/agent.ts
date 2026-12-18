import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createPhantomInfoServer } from '../../src/server.mts';
import { readTopics } from '../../src/topics.mts';

export type ToolAnswer = { content: { type: string; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
export type ListedTool = { name: string; description?: string; inputSchema: { properties?: Record<string, { enum?: string[] }> }; annotations?: Record<string, boolean> };
export type ProtocolReply = { result?: unknown; error?: { code: number; message: string } };

export async function connectAgent() {
  const [agentSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createPhantomInfoServer(readTopics()).connect(serverSide);
  const waiting = new Map<number, (reply: ProtocolReply) => void>();
  agentSide.onmessage = (message) => {
    const reply = message as ProtocolReply & { id?: number };
    if (typeof reply.id === 'number') waiting.get(reply.id)?.(reply);
  };
  await agentSide.start();
  let nextId = 1;
  const ask = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<ProtocolReply>((resolve) => {
      const id = nextId++;
      waiting.set(id, resolve);
      void agentSide.send({ jsonrpc: '2.0', id, method, params });
    });
  await ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test-agent', version: '1.0.0' } });
  await agentSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  return {
    close: () => agentSide.close(),
    listTools: async () => ((await ask('tools/list')).result as { tools: ListedTool[] }).tools,
    callTool: (name: string, args: Record<string, unknown> = {}) => ask('tools/call', { name, arguments: args }),
  };
}
