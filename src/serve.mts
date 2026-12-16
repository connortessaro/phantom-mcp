// docs: Serves the Phantom dashboard tools over the Model Context Protocol on stdin and stdout, using the management session phantom login saved. Nothing else prints to stdout because stdout belongs to the protocol
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import type { Env } from './core/state.mts';
import { createPhantomMcpServer } from './mcp/tools.mts';
import { workspaceClientFromSavedSession } from './mcp/workspace-client.mts';

export type ServePhantomMcpOptions = { env?: Env; baseUrl?: string };

export async function servePhantomMcp(options: ServePhantomMcpOptions = {}): Promise<void> {
  const env = options.env ?? (process.env as Env);
  const workspace = workspaceClientFromSavedSession(env, options.baseUrl ?? env.PHANTOM_BASE_URL);
  serveStdio(() => createPhantomMcpServer(workspace));
}
