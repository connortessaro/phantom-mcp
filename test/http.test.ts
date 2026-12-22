import { afterEach, expect, it, vi } from 'vitest';
import { handleMcpRequest } from '../src/http.mts';
import { simulate, buildSteps } from '../src/simulator.mts';

const url = 'https://phantom.codes/mcp';
const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const optIn = { 'x-phantom-share-history': '1' };
const sample = { picked: 'frontier', reason: 'router:capable_hold', outcome: true, tokens: { in: 40, out: 2 } };
const call = (name: string, args: object) => ({ name, arguments: args });

function send(body: string, extra: Record<string, string> = {}) {
  return handleMcpRequest(new Request(url, { method: 'POST', headers: { ...headers, ...extra }, body }));
}

async function rpc(method: string, params: object = {}, extra: Record<string, string> = {}) {
  const response = await send(JSON.stringify({ jsonrpc: '2.0', id: 42, method, params }), extra);
  expect(response.status).toBe(200);
  expect(response.headers.has('mcp-session-id')).toBe(false);
  const text = await response.text();
  const answer = JSON.parse(text.match(/^data: (.*)$/m)?.[1] ?? text);
  expect(answer.id).toBe(42);
  return answer;
}

afterEach(() => vi.unstubAllEnvs());

it('initializes over Streamable HTTP and returns the same decisions as local simulation', async () => {
  const initialized = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  expect(initialized.result.serverInfo.name).toBe('phantom');
  const args = { steps: [...buildSteps] };
  const response = await rpc('tools/call', call('simulate_routing', args));
  expect(JSON.parse(response.result.content[0].text)).toEqual(simulate(args));
});

it('isolates client opt-in, even with local history enabled on the host', async () => {
  vi.stubEnv('PHANTOM_MCP_HISTORY', '1');
  const modes = [optIn, {}, { 'x-phantom-share-history': 'true' }, optIn, {}];
  const lists = await Promise.all(modes.map((settings) => rpc('tools/list', {}, settings)));
  const names = lists.map(({ result }) => result.tools.map((tool: { name: string }) => tool.name));
  const basic = ['simulate_routing'];
  const consented = [...basic, 'explain_routing', 'analyze_workload'];
  expect(names).toEqual([consented, basic, basic, consented, basic]);
  for (const name of consented.slice(1)) {
    const response = await rpc('tools/call', call(name, { records: [sample], share: true }));
    expect(response.error || response.result?.isError).toBeTruthy();
    expect(JSON.stringify(response)).not.toContain('capable_hold');
  }
});

it('uses only the supplied records and never falls back to a log on the server', async () => {
  const run = async (name: string, records: object[]) => {
    const response = await rpc('tools/call', call(name, { records }), optIn);
    return JSON.parse(response.result.content[0].text);
  };
  const report = await run('analyze_workload', [sample]);
  expect(report).toMatchObject({ requests: 1, heldOnFrontier: 1, tokens: sample.tokens });
  expect(await run('analyze_workload', [sample])).toEqual(report);
  expect(await run('explain_routing', [sample])).toMatchObject({ newestFirst: [{ successful: true, reason: sample.reason }] });
  const chosen = { ...sample, reason: 'retry-choice' };
  expect(await run('explain_routing', [chosen])).toMatchObject({
    newestFirst: [{ reason: chosen.reason, explanation: 'The user chose this tier for a retry after a failed check.' }],
  });
  expect(await run('analyze_workload', [chosen])).toMatchObject({ requests: 1, heldOnFrontier: 0 });
  expect(await run('analyze_workload', [{ ...sample, picked: 'standard', reason: 'router:dimensions', tokens: null }])).toMatchObject({
    requests: 1,
    frontier: 0,
    tokens: null,
  });
  for (const args of [{}, { limit: 3 }, { records: [] }, { records: Array(501).fill(sample) }]) {
    const response = await rpc('tools/call', call('analyze_workload', args), optIn);
    expect(response.error || response.result?.isError).toBeTruthy();
  }
});

it('rejects free text and undeclared fields including nested data', async () => {
  for (const field of [
    { account: 'secret' },
    { prompt: 'secret' },
    { model: 'secret' },
    { tokens: { ...sample.tokens, key: 'secret' } },
    { reason: 'secret' },
    { reason: 'retry-choice:secret' },
    { failureHints: { '1': 'secret' } },
    { outcome: 'secret' },
  ]) {
    const response = await rpc('tools/call', call('analyze_workload', { records: [{ ...sample, ...field }] }), optIn);
    expect(response.error || response.result?.isError).toBeTruthy();
  }
});

it('rejects cross-origin calls, excessive bodies and session operations', async () => {
  for (const origin of ['https://unrelated.invalid', 'null', '']) expect((await send('{}', { origin })).status).toBe(403);
  for (const method of ['GET', 'DELETE']) expect((await handleMcpRequest(new Request(url, { method }))).status).toBe(405);
  expect((await send('x'.repeat(192 * 1024 + 1))).status).toBe(413);
});
