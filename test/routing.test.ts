import { it, expect } from 'vitest';
import { mkdtempSync, symlinkSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from '../src/history.mts';
import { simulate, buildSteps } from '../src/simulator.mts';
import { connectAgent, type ToolAnswer } from './helpers/agent.ts';

it('compares independent presets, resets on replay and never runs input', async () => {
  const result = simulate({ steps: [...buildSteps] });
  expect(result.events.map((e) => e.decisions[0].source)).toEqual(['fall_open', 'override', 'capable_hold', 'capable_hold', 'dimensions']);
  expect(result.events[1].decisions.map((d) => d.heldRequests)).toEqual([2, 4, 8]);
  expect(simulate({ steps: [...buildSteps] })).toEqual(result);
  const agent = await connectAgent();
  try {
    for (const [name, args] of [
      ['simulate_routing', {}],
      ['search_knowledge', { query: 'hold' }],
      ['explain_algorithm', {}],
    ] as const) {
      const answer = (await agent.callTool(name, args)).result as ToolAnswer;
      expect(answer.isError).toBeFalsy();
      expect(answer.content[0].text).toContain('hold');
    }
    const bad = await agent.callTool('simulate_routing', { steps: ['shell'] });
    expect(bad.error || (bad.result as ToolAnswer).isError).toBeTruthy();
  } finally {
    await agent.close();
  }
});
it('requires opt-in, filters sensitive fields and reads newest records across rotation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ph-mcp-test-'));
  const env = { PHANTOM_STATE_DIR: dir, PHANTOM_MCP_HISTORY: '1' };
  const file = join(dir, 'local/requests.jsonl');
  const previous = join(dir, 'local/requests.1.jsonl');
  const record = {
    v: 2,
    picked: 'frontier',
    reason: 'router:capable_hold',
    held_requests: 1,
    sensitivity: 'strict',
    outcome: 'ok',
    tokens: null,
    account: 'private',
    model: 'private',
    prompt: 'private',
    signals: { extra: 'private' },
  };
  try {
    expect(inspect(1, true, {})).toHaveProperty('error');
    expect(inspect(1, true, env)).toMatchObject({ requests: 0 });
    mkdirSync(join(dir, 'local'));
    writeFileSync(file, JSON.stringify(record) + '\nbad\n');
    writeFileSync(previous, JSON.stringify({ ...record, reason: 'private', tokens: { in: 0, out: 0 } }));
    expect(inspect(1, false, env)).toMatchObject({ tokens: null, measuredRequests: 0, heldOnFrontier: 1 });
    expect(inspect(5, false, env)).toMatchObject({ tokens: { in: 0, out: 0 }, measuredRequests: 1, skipped: 1, frontierPercent: 100 });
    expect(JSON.stringify(inspect(5, true, env))).not.toContain('private');
    rmSync(file);
    symlinkSync(previous, file);
    expect(inspect(5, true, env)).toHaveProperty('error');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
