// docs: The tools phantom mcp serves (src/mcp/tools.mts), driven through the real MCP server over an in-memory pipe and the real workspace client, with fetch answered by a recording stand-in for the workspace API: the tool list and what each tool's annotations promise, the call each tool makes, the key secret that creating and rotating return, the error result a failed call gives, a success answer that is not the data a tool promises, and an argument the schema refuses
import { afterEach, describe, expect, it } from 'vitest';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { saveManagementSession } from '../src/agents/management-session.mts';
import { PhantomApiError } from '../src/core/errors.mts';
import { createPhantomMcpServer } from '../src/mcp/tools.mts';
import { workspaceClientFromSavedSession, type WorkspaceClient, type WorkspaceView } from '../src/mcp/workspace-client.mts';
import { cleanDirs, tenv } from './helpers/env.ts';
import { BASE, json, stubFetch } from './helpers/fetch.ts';

type RecordedCall = { method: string; path: string; body: unknown };
type ToolAnswer = { content: { type: string; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
type ListedTool = { name: string; description?: string; annotations?: Record<string, boolean> };

const WORKSPACE: WorkspaceView = {
  id: 'ws_1',
  name: 'Connor',
  account_linked: true,
  balance_usd: 12.5,
  billing_state: 'active',
  held_usd: 0.25,
  access: [
    { id: 'acc_device', kind: 'device', expires_at: '2027-01-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z' },
    { id: 'acc_browser', kind: 'session', expires_at: null, created_at: '2026-11-01T00:00:00Z' },
  ],
  keys: [
    { id: 'key_laptop', name: 'My laptop', prefix: 'sk-phantom-9f2a', is_active: true, spent_usd: 8.42, limit_usd: 25, budget_usd: null, rate_usd_per_min: null, period_days: null, expires_at: '2027-12-01T00:00:00Z' },
  ],
  charges: Array.from({ length: 30 }, (_, index) => ({
    model: 'phantom',
    why: index % 2 ? 'hard task' : null,
    prompt_tokens: 100 + index,
    completion_tokens: 50,
    cost_usd: 0.01,
    created_at: `2026-12-${String(30 - index).padStart(2, '0')}T10:00:00Z`,
  })),
};

const SPEND_REPORT = {
  scope: 'workspace',
  from: '2026-12-01',
  to: '2026-12-15',
  total: { calls: 3, spent_usd: 1, prompt_tokens: 300, completion_tokens: 150 },
  keys: [],
  models: [],
  days: [],
  routing: { available: false },
};

const realFetch = globalThis.fetch;
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  globalThis.fetch = realFetch;
  cleanDirs();
});

function standInWorkspace(answers: Record<string, unknown>) {
  const env = tenv();
  saveManagementSession(env, BASE, { workspaceId: 'ws_1', managementToken: 'management-token' });
  const workspaceUrl = `${BASE}/workspaces/ws_1`;
  const calls: RecordedCall[] = [];
  stubFetch((url, init) => {
    const method = init.method ?? 'GET';
    const path = url.slice(workspaceUrl.length);
    calls.push({ method, path, body: init.body === undefined ? undefined : JSON.parse(String(init.body)) });
    const answer = answers[`${method} ${path}`];
    if (answer === undefined) return json({ error: { code: 'not_found', message: 'Key not found.' } }, 404);
    if (answer instanceof PhantomApiError) return json({ error: { code: answer.code, message: answer.message } }, answer.status);
    if (answer instanceof Response) return answer.clone();
    return json(answer);
  });
  return { workspace: workspaceClientFromSavedSession(env, BASE), calls };
}

async function connectAgent(workspace: WorkspaceClient) {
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
  closers.push(() => agentSide.close());
  return {
    listTools: async () => ((await ask('tools/list')).result as { tools: ListedTool[] }).tools,
    callTool: async (name: string, args: Record<string, unknown> = {}) => {
      const reply = await ask('tools/call', { name, arguments: args });
      return reply.result as ToolAnswer;
    },
  };
}

describe('the tool list', () => {
  it('has one tool for each thing the dashboard does, each with a description and all four hints', async () => {
    const agent = await connectAgent(standInWorkspace({}).workspace);
    const tools = await agent.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'phantom_create_key',
      'phantom_delete_workspace',
      'phantom_get_balance',
      'phantom_get_billing_link',
      'phantom_get_spend',
      'phantom_list_keys',
      'phantom_list_management_access',
      'phantom_list_recent_usage',
      'phantom_revoke_key',
      'phantom_revoke_management_access',
      'phantom_rotate_key',
      'phantom_update_key_controls',
    ]);
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(Object.keys(tool.annotations ?? {}).sort(), tool.name).toEqual(['destructiveHint', 'idempotentHint', 'openWorldHint', 'readOnlyHint']);
    }
  });

  it('marks exactly the tools that destroy something as destructive, so a client asks before running them', async () => {
    const agent = await connectAgent(standInWorkspace({}).workspace);
    const tools = await agent.listTools();
    const destructive = tools.filter((tool) => tool.annotations?.destructiveHint).map((tool) => tool.name).sort();
    expect(destructive).toEqual(['phantom_delete_workspace', 'phantom_revoke_key', 'phantom_revoke_management_access', 'phantom_rotate_key']);
    const readOnly = tools.filter((tool) => tool.annotations?.readOnlyHint).map((tool) => tool.name).sort();
    expect(readOnly).toEqual(['phantom_get_balance', 'phantom_get_spend', 'phantom_list_keys', 'phantom_list_management_access', 'phantom_list_recent_usage']);
  });
});

describe('reading', () => {
  it('reads the balance', async () => {
    const { workspace } = standInWorkspace({ 'GET ': WORKSPACE });
    const answer = await (await connectAgent(workspace)).callTool('phantom_get_balance');
    expect(answer.structuredContent).toEqual({ workspace_name: 'Connor', balance_usd: 12.5, held_usd: 0.25, billing_state: 'active', account_linked: true });
  });

  it('lists keys with their ids and limits and without a secret', async () => {
    const { workspace } = standInWorkspace({ 'GET ': WORKSPACE });
    const answer = await (await connectAgent(workspace)).callTool('phantom_list_keys');
    expect(answer.structuredContent).toEqual({
      keys: [
        { key_id: 'key_laptop', name: 'My laptop', prefix: 'sk-phantom-9f2a', is_active: true, spent_usd: 8.42, limit_usd: 25, budget_usd: null, period_days: null, rate_usd_per_min: null, expires_at: '2027-12-01T00:00:00Z' },
      ],
    });
    expect(answer.content[0].text).not.toMatch(/api_key|sk-phantom-[0-9a-f]{20}/);
  });

  it('reads spend for a range, and for this month when none is given', async () => {
    const { workspace, calls } = standInWorkspace({ 'GET /spend?from=2026-12-01&to=2026-12-15': SPEND_REPORT, 'GET /spend': SPEND_REPORT });
    const agent = await connectAgent(workspace);
    expect((await agent.callTool('phantom_get_spend', { from: '2026-12-01', to: '2026-12-15' })).structuredContent).toEqual(SPEND_REPORT);
    await agent.callTool('phantom_get_spend');
    expect(calls.map((call) => call.path)).toEqual(['/spend?from=2026-12-01&to=2026-12-15', '/spend']);
  });

  it('lists the newest requests first, 20 by default and as many as asked up to 50', async () => {
    const { workspace } = standInWorkspace({ 'GET ': WORKSPACE });
    const agent = await connectAgent(workspace);
    const fewer = (await agent.callTool('phantom_list_recent_usage')).structuredContent as { requests: { at: string }[]; shown: number; available: number };
    expect(fewer.shown).toBe(20);
    expect(fewer.available).toBe(30);
    expect(fewer.requests[0].at).toBe('2026-12-30T10:00:00Z');
    const all = (await agent.callTool('phantom_list_recent_usage', { limit: 50 })).structuredContent as { shown: number };
    expect(all.shown).toBe(30);
  });

  it('lists management access with ids, leaving out a browser session the dashboard keeps for /keys', async () => {
    const { workspace } = standInWorkspace({ 'GET ': WORKSPACE });
    const answer = await (await connectAgent(workspace)).callTool('phantom_list_management_access');
    expect((answer.structuredContent as { access: { access_id: string }[] }).access.map((entry) => entry.access_id)).toEqual(['acc_device']);
    const guest = standInWorkspace({ 'GET ': { ...WORKSPACE, account_linked: false } });
    const guestAnswer = await (await connectAgent(guest.workspace)).callTool('phantom_list_management_access');
    expect((guestAnswer.structuredContent as { access: { access_id: string }[] }).access.map((entry) => entry.access_id)).toEqual(['acc_device', 'acc_browser']);
  });
});

describe('keys', () => {
  it('creates a key and hands the agent its secret, with a name and a limit', async () => {
    const { workspace, calls } = standInWorkspace({ 'POST /keys': { api_key: 'sk-phantom-brandnew', key_id: 'key_ci', key_name: 'CI' } });
    const answer = await (await connectAgent(workspace)).callTool('phantom_create_key', { name: 'CI', limit_usd: 5 });
    expect(calls).toEqual([{ method: 'POST', path: '/keys', body: { name: 'CI', limit_usd: 5 } }]);
    expect(answer.structuredContent).toMatchObject({ api_key: 'sk-phantom-brandnew', key_id: 'key_ci', key_name: 'CI' });
    expect(answer.content[0].text).toContain('sk-phantom-brandnew');
  });

  it('creates a key with no limit when none is given', async () => {
    const { workspace, calls } = standInWorkspace({ 'POST /keys': { api_key: 'sk-phantom-x', key_id: 'key_x', key_name: 'API key' } });
    await (await connectAgent(workspace)).callTool('phantom_create_key');
    expect(calls[0].body).toEqual({ limit_usd: null });
  });

  it('changes only what it is given, and null removes a limit', async () => {
    const { workspace, calls } = standInWorkspace({ 'PATCH /keys/key_laptop': { updated: true } });
    const agent = await connectAgent(workspace);
    await agent.callTool('phantom_update_key_controls', { key_id: 'key_laptop', limit_usd: null, budget_usd: 10, period_days: 30 });
    expect(calls[0].body).toEqual({ limit_usd: null, budget_usd: 10, period_days: 30 });
  });

  it('refuses a change that changes nothing, and says what to send', async () => {
    const { workspace, calls } = standInWorkspace({});
    const answer = await (await connectAgent(workspace)).callTool('phantom_update_key_controls', { key_id: 'key_laptop' });
    expect(answer.isError).toBe(true);
    expect(answer.content[0].text).toContain('Send at least one of');
    expect(calls).toEqual([]);
  });

  it('rotates a key and returns the new secret', async () => {
    const { workspace, calls } = standInWorkspace({ 'POST /keys/key_laptop': { api_key: 'sk-phantom-rotated', key_id: 'key_new' } });
    const answer = await (await connectAgent(workspace)).callTool('phantom_rotate_key', { key_id: 'key_laptop' });
    expect(calls).toEqual([{ method: 'POST', path: '/keys/key_laptop', body: { action: 'rotate' } }]);
    expect(answer.structuredContent).toMatchObject({ api_key: 'sk-phantom-rotated' });
  });

  it('revokes a key', async () => {
    const { workspace, calls } = standInWorkspace({ 'DELETE /keys/key_laptop': { revoked: true } });
    const answer = await (await connectAgent(workspace)).callTool('phantom_revoke_key', { key_id: 'key_laptop' });
    expect(calls).toEqual([{ method: 'DELETE', path: '/keys/key_laptop', body: undefined }]);
    expect(answer.structuredContent).toEqual({ revoked: true, key_id: 'key_laptop' });
  });

  it('escapes a key id so it cannot reach another path', async () => {
    const { workspace, calls } = standInWorkspace({});
    await (await connectAgent(workspace)).callTool('phantom_revoke_key', { key_id: '../billing/portal' });
    expect(calls[0].path).toBe('/keys/..%2Fbilling%2Fportal');
  });
});

describe('billing, access and deleting', () => {
  it('gets the Stripe link for each purpose', async () => {
    const { workspace, calls } = standInWorkspace({
      'POST /billing/start': { checkout_url: 'https://checkout.stripe.test/c' },
      'POST /billing/portal': { portal_url: 'https://billing.stripe.test/p' },
    });
    const agent = await connectAgent(workspace);
    expect((await agent.callTool('phantom_get_billing_link', { purpose: 'add_payment_method' })).structuredContent).toEqual({ purpose: 'add_payment_method', url: 'https://checkout.stripe.test/c' });
    expect((await agent.callTool('phantom_get_billing_link', { purpose: 'manage_billing' })).structuredContent).toEqual({ purpose: 'manage_billing', url: 'https://billing.stripe.test/p' });
    expect(calls.map((call) => call.path)).toEqual(['/billing/start', '/billing/portal']);
  });

  it('revokes one management access, and refuses a browser session the dashboard keeps for /keys', async () => {
    const { workspace, calls } = standInWorkspace({ 'GET ': WORKSPACE, 'DELETE /access/acc_device': { revoked: true } });
    const agent = await connectAgent(workspace);
    await agent.callTool('phantom_revoke_management_access', { access_id: 'acc_device' });
    expect(calls[1]).toEqual({ method: 'DELETE', path: '/access/acc_device', body: undefined });
    const browser = await agent.callTool('phantom_revoke_management_access', { access_id: 'acc_browser' });
    expect(browser.isError).toBe(true);
    expect(browser.content[0].text).toMatch(/browser session.*\/keys/);
  });

  it('deletes the workspace only when the name confirms it', async () => {
    const { workspace, calls } = standInWorkspace({ 'GET ': WORKSPACE, 'DELETE ': { deleted: true } });
    const agent = await connectAgent(workspace);
    const refused = await agent.callTool('phantom_delete_workspace', { name: 'Wrong workspace' });
    expect(refused.isError).toBe(true);
    const answer = await agent.callTool('phantom_delete_workspace', { name: 'Connor' });
    expect(calls.filter((call) => call.method === 'DELETE')).toEqual([{ method: 'DELETE', path: '', body: undefined }]);
    expect(answer.structuredContent).toEqual({ deleted: true });
  });
});

describe('failures', () => {
  it("gives the server's sentence back as an error result the agent can read", async () => {
    const refusal = new PhantomApiError(409, '409', 'This workspace still has credit. Spend or refund it first.');
    const { workspace } = standInWorkspace({ 'GET ': WORKSPACE, 'DELETE ': refusal });
    const answer = await (await connectAgent(workspace)).callTool('phantom_delete_workspace', { name: 'Connor' });
    expect(answer.isError).toBe(true);
    expect(answer.content[0].text).toBe('This workspace still has credit. Spend or refund it first.');
  });

  it('falls back to the billing portal when a workspace that already bills asks to add a card', async () => {
    const busy = new PhantomApiError(409, 'already_billing', 'This workspace already bills.');
    const { workspace, calls } = standInWorkspace({ 'POST /billing/start': busy, 'POST /billing/portal': { portal_url: 'https://billing.stripe.test/p' } });
    const answer = await (await connectAgent(workspace)).callTool('phantom_get_billing_link', { purpose: 'add_payment_method' });
    expect(answer.structuredContent).toEqual({ purpose: 'manage_billing', url: 'https://billing.stripe.test/p' });
    expect(calls.map((call) => call.path)).toEqual(['/billing/start', '/billing/portal']);
  });

  it('refuses an argument the schema does not allow before calling the workspace', async () => {
    const { workspace, calls } = standInWorkspace({});
    const agent = await connectAgent(workspace);
    expect((await agent.callTool('phantom_create_key', { limit_usd: -5 })).isError).toBe(true);
    expect((await agent.callTool('phantom_get_spend', { from: 'last week' })).isError).toBe(true);
    expect((await agent.callTool('phantom_list_recent_usage', { limit: 500 })).isError).toBe(true);
    expect(calls).toEqual([]);
  });
});

const htmlPageHoldingASecret = new Response('<html>Sign in. sk-phantom-leaked-from-page</html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });

const SUCCESS_ANSWERS_THAT_ARE_NOT_DATA = [
  { label: 'an HTML page', answer: htmlPageHoldingASecret, named: ['HTTP 200', 'text/html'] },
  { label: 'an empty body', answer: new Response('', { status: 200 }), named: ['HTTP 200'] },
  { label: 'JSON null', answer: json(null), named: ['HTTP 200', 'application/json'] },
  { label: 'a JSON object without the promised fields', answer: json({}), named: ['HTTP 200', 'application/json'] },
];

const EVERY_TOOL_CALL: { tool: string; args: Record<string, unknown>; answeredBy: string; answeredFirst?: Record<string, unknown> }[] = [
  { tool: 'phantom_get_balance', args: {}, answeredBy: 'GET ' },
  { tool: 'phantom_list_keys', args: {}, answeredBy: 'GET ' },
  { tool: 'phantom_create_key', args: { name: 'CI' }, answeredBy: 'POST /keys' },
  { tool: 'phantom_update_key_controls', args: { key_id: 'key_laptop', name: 'Laptop' }, answeredBy: 'PATCH /keys/key_laptop' },
  { tool: 'phantom_rotate_key', args: { key_id: 'key_laptop' }, answeredBy: 'POST /keys/key_laptop' },
  { tool: 'phantom_revoke_key', args: { key_id: 'key_laptop' }, answeredBy: 'DELETE /keys/key_laptop' },
  { tool: 'phantom_get_spend', args: {}, answeredBy: 'GET /spend' },
  { tool: 'phantom_list_recent_usage', args: {}, answeredBy: 'GET ' },
  { tool: 'phantom_get_billing_link', args: { purpose: 'add_payment_method' }, answeredBy: 'POST /billing/start' },
  { tool: 'phantom_get_billing_link', args: { purpose: 'manage_billing' }, answeredBy: 'POST /billing/portal' },
  { tool: 'phantom_list_management_access', args: {}, answeredBy: 'GET ' },
  { tool: 'phantom_revoke_management_access', args: { access_id: 'acc_device' }, answeredBy: 'DELETE /access/acc_device', answeredFirst: { 'GET ': WORKSPACE } },
  { tool: 'phantom_delete_workspace', args: { name: 'Connor' }, answeredBy: 'DELETE ', answeredFirst: { 'GET ': WORKSPACE } },
];

describe.each(EVERY_TOOL_CALL)('$tool $args when a success answer is not the data it promises', ({ tool, args, answeredBy, answeredFirst }) => {
  it.each(SUCCESS_ANSWERS_THAT_ARE_NOT_DATA)('fails on $label, naming the status and content type but not the body', async ({ answer, named }) => {
    const { workspace } = standInWorkspace({ ...answeredFirst, [answeredBy]: answer });
    const result = await (await connectAgent(workspace)).callTool(tool, args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    for (const part of named) expect(result.content[0].text).toContain(part);
    expect(result.content[0].text).not.toMatch(/sk-phantom-leaked|shown once/);
  });
});

describe('answers that need a specific sentence', () => {
  it('names the missing api_key when a created key comes back without its secret', async () => {
    const { workspace } = standInWorkspace({ 'POST /keys': { key_id: 'key_ci', key_name: 'CI' } });
    const result = await (await connectAgent(workspace)).callTool('phantom_create_key', { name: 'CI' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('api_key');
  });

  it('says to sign out and sign in again when the server no longer accepts the management sign-in', async () => {
    const refused = json({ error: 'This sign-in no longer works. Sign in again: run `phantom login` in the CLI, or sign in on /keys.' }, 401);
    const { workspace } = standInWorkspace({ 'GET ': refused });
    const result = await (await connectAgent(workspace)).callTool('phantom_get_balance');
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('phantom logout, then phantom login');
  });

  it('calls a plain-text 429 a rate limit, not a wrong PHANTOM_BASE_URL', async () => {
    const limited = new Response('Too Many Requests', { status: 429, headers: { 'content-type': 'text/plain' } });
    const { workspace } = standInWorkspace({ 'GET ': limited });
    const result = await (await connectAgent(workspace)).callTool('phantom_get_balance');
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('HTTP 429');
    expect(result.content[0].text).not.toContain('PHANTOM_BASE_URL');
  });
});
