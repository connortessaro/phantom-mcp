import { saveManagementSession } from '../../src/agents/management-session.mts';
import { workspaceClientFromSavedSession, type WorkspaceView } from '../../src/mcp/workspace-client.mts';
import { tenv } from './env.ts';
import { BASE, json, stubFetch } from './fetch.ts';

export const MANAGEMENT_TOKEN = 'management-token-that-belongs-only-in-the-authorization-header';
export const WORKSPACE_ID = 'ws_1';
export const WORKSPACE_NAME = 'Connor';
export const WORKSPACE_PATHNAME = `/workspaces/${WORKSPACE_ID}`;

export type RecordedRequest = {
  method: string;
  url: string;
  effectivePathname: string;
  effectiveSearch: string;
  authorization: string | null;
  body: unknown;
};

export type Answerer = (request: RecordedRequest) => Response;

export function workspaceViewFixture(overrides: Partial<WorkspaceView> = {}): WorkspaceView {
  return {
    id: WORKSPACE_ID,
    name: WORKSPACE_NAME,
    account_linked: true,
    balance_usd: 12.5,
    billing_state: 'active',
    held_usd: 0.25,
    access: [{ id: 'acc_device', kind: 'device', expires_at: '2027-01-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z' }],
    keys: [
      { id: 'key_laptop', name: 'My laptop', prefix: 'sk-phantom-9f2a', is_active: true, spent_usd: 8.42, limit_usd: 25, budget_usd: null, rate_usd_per_min: null, period_days: null, expires_at: '2027-12-01T00:00:00Z' },
    ],
    charges: [],
    ...overrides,
  };
}

export const SPEND_REPORT_FIXTURE = {
  scope: 'workspace',
  from: '2026-12-01',
  to: '2026-12-15',
  total: { calls: 3, spent_usd: 1, prompt_tokens: 300, completion_tokens: 150 },
  keys: [],
  models: [],
  days: [],
  routing: { available: false },
};

const ONE_SEGMENT = '[^/]+';
const KEY_AMOUNT_AND_PERIOD_FIELDS = ['limit_usd', 'budget_usd', 'period_days', 'rate_usd_per_min'] as const;

export function workspaceServerModel(initialView: WorkspaceView = workspaceViewFixture()) {
  let workspaceExists = true;
  let view: WorkspaceView = structuredClone(initialView);
  let secretsIssued = 0;
  const lastSegmentDecoded = (pathname: string) => decodeURIComponent(pathname.slice(pathname.lastIndexOf('/') + 1));
  const notFound = (what: string) => json({ error: `${what} not found.` }, 404);
  const activeKeyAt = (pathname: string) => view.keys.find((key) => key.id === lastSegmentDecoded(pathname));
  const pathnameOf = (suffix: string) => new RegExp(`^${WORKSPACE_PATHNAME}${suffix}$`);

  const routes: { method: string; pathname: RegExp; answer: (request: RecordedRequest) => Response }[] = [
    { method: 'GET', pathname: pathnameOf(''), answer: () => json(view) },
    {
      method: 'DELETE',
      pathname: pathnameOf(''),
      answer: () => {
        workspaceExists = false;
        return json({ deleted: true });
      },
    },
    {
      method: 'POST',
      pathname: pathnameOf('/keys'),
      answer: ({ body }) => {
        const { name, limit_usd } = body as { name?: string; limit_usd: number | null };
        secretsIssued += 1;
        const created = { ...view.keys[0], id: `key_created_${secretsIssued}`, name: name ?? 'API key', prefix: `sk-phantom-c${secretsIssued}`, is_active: true, spent_usd: 0, limit_usd, budget_usd: null, rate_usd_per_min: null, period_days: null };
        view.keys.push(created);
        return json({ api_key: `sk-phantom-created-${secretsIssued}`, key_id: created.id, key_name: created.name });
      },
    },
    {
      method: 'PATCH',
      pathname: pathnameOf(`/keys/${ONE_SEGMENT}`),
      answer: ({ effectivePathname, body }) => {
        const key = activeKeyAt(effectivePathname);
        if (!key) return notFound('Key');
        const changes = body as Record<string, unknown>;
        if (typeof changes.name === 'string') key.name = changes.name;
        for (const field of KEY_AMOUNT_AND_PERIOD_FIELDS) if (field in changes) key[field] = changes[field] as number | null;
        return json({ updated: true });
      },
    },
    {
      method: 'POST',
      pathname: pathnameOf(`/keys/${ONE_SEGMENT}`),
      answer: ({ effectivePathname }) => {
        const key = activeKeyAt(effectivePathname);
        if (!key) return notFound('Key');
        if (!key.is_active) return json({ error: 'That key is revoked.' }, 409);
        secretsIssued += 1;
        key.id = `key_rotated_${secretsIssued}`;
        return json({ api_key: `sk-phantom-rotated-${secretsIssued}`, key_id: key.id });
      },
    },
    {
      method: 'DELETE',
      pathname: pathnameOf(`/keys/${ONE_SEGMENT}`),
      answer: ({ effectivePathname }) => {
        const key = activeKeyAt(effectivePathname);
        if (!key) return notFound('Key');
        key.is_active = false;
        return json({ revoked: true });
      },
    },
    { method: 'GET', pathname: pathnameOf('/spend'), answer: () => json(SPEND_REPORT_FIXTURE) },
    { method: 'POST', pathname: pathnameOf('/billing/start'), answer: () => json({ checkout_url: 'https://checkout.stripe.test/c' }) },
    { method: 'POST', pathname: pathnameOf('/billing/portal'), answer: () => json({ portal_url: 'https://billing.stripe.test/p' }) },
    {
      method: 'DELETE',
      pathname: pathnameOf(`/access/${ONE_SEGMENT}`),
      answer: ({ effectivePathname }) => {
        const accessId = lastSegmentDecoded(effectivePathname);
        if (!view.access.some((entry) => entry.id === accessId)) return notFound('Credential');
        view.access = view.access.filter((entry) => entry.id !== accessId);
        return json({ revoked: true });
      },
    },
  ];

  const answer: Answerer = (request) => {
    if (!workspaceExists) return notFound('Workspace');
    const route = routes.find((candidate) => candidate.method === request.method && candidate.pathname.test(request.effectivePathname));
    return route ? route.answer(request) : json({ error: 'Not found.' }, 404);
  };

  return { answer, current: () => ({ workspaceExists, view: structuredClone(view) }) };
}

export const answerLikeTheServer = (view?: WorkspaceView): Answerer => workspaceServerModel(view).answer;

export function standInWorkspace(options: { answerer?: Answerer; baseUrl?: string; workspaceId?: string; managementToken?: string } = {}) {
  const env = tenv();
  const baseUrl = options.baseUrl ?? BASE;
  saveManagementSession(env, baseUrl, {
    workspaceId: options.workspaceId ?? WORKSPACE_ID,
    managementToken: options.managementToken ?? MANAGEMENT_TOKEN,
  });
  const requests: RecordedRequest[] = [];
  const answering = { answerer: options.answerer ?? answerLikeTheServer() };
  stubFetch((url, init) => {
    const effective = new URL(url);
    const request: RecordedRequest = {
      method: init.method ?? 'GET',
      url,
      effectivePathname: effective.pathname,
      effectiveSearch: effective.search,
      authorization: (init.headers as Record<string, string> | undefined)?.Authorization ?? null,
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
    };
    requests.push(request);
    return answering.answerer(request);
  });
  return {
    workspace: workspaceClientFromSavedSession(env, baseUrl),
    requests,
    answerWith: (answerer: Answerer) => {
      answering.answerer = answerer;
    },
    forgetRequests: () => {
      requests.length = 0;
    },
  };
}
