import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createPhantomMcpServer } from "./mcp/tools.mjs";
import { workspaceClientFromSavedSession } from "./mcp/workspace-client.mjs";
export async function servePhantomMcp(options = {}) {
    const env = options.env ?? process.env;
    const workspace = workspaceClientFromSavedSession(env, options.baseUrl ?? env.PHANTOM_BASE_URL);
    serveStdio(() => createPhantomMcpServer(workspace));
}
