import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { simulate, simulationInput } from './simulator.mts';
import { VERSION } from './version.mts';

export const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export function answer(value: object): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], ...('error' in value && { isError: true }) };
}

export function createSimulationServer() {
  const server = new McpServer({ name: 'phantom', version: VERSION });
  server.registerTool(
    'simulate_routing',
    {
      description:
        'Compare synthetic tool steps across Balanced, Conservative and Strict with the public Rust router. Use step names only. No prompts or model calls.',
      inputSchema: simulationInput,
      annotations: readOnly,
    },
    (input) => answer(simulate(input)),
  );
  return server;
}
