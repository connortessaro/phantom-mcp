import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { connectAgent } from './helpers/agent.ts';

it('offers only the three read-only routing tools locally', async () => {
  const agent = await connectAgent();
  try {
    const tools = await agent.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toEqual(['simulate_routing', 'explain_routing', 'analyze_workload']);
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
    expect(Array.from(readme.matchAll(/^\| `(\w+)` \|/gm), (match) => match[1])).toEqual(names);
    for (const tool of tools) {
      expect(tool.annotations).toEqual({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    }
  } finally {
    await agent.close();
  }
});
