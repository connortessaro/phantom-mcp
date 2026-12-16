// docs: The tools phantom mcp gives an agent, one for each thing the dashboard does: read the balance, keys, spend and recent usage; create, change, rotate and revoke a key (creating or rotating returns the new key itself, shown once, so the agent can hand it over or store it); get the Stripe link to add a payment method or manage billing; list and revoke the management access phantom login made; delete the workspace. Every tool names its effect in `annotations`, so a client asks the person before a destructive one. A failed call comes back as an error result the agent can read, never as a protocol error
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { CliError, PhantomApiError } from '../core/errors.mts';
import { VERSION } from '../core/version.mts';
import type { WorkspaceClient, WorkspaceView } from './workspace-client.mts';

const READS_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const CHANGES_SETTINGS = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const CREATES_SOMETHING = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const DESTROYS_SOMETHING = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;
const REVOKES_ONE_KEY = { ...DESTROYS_SOMETHING, idempotentHint: true } as const;

const DEFAULT_RECENT_USAGE_ROWS = 20;
const MAX_RECENT_USAGE_ROWS = 50;
const MICRO_USD_PER_USD = 1_000_000;
const ONE_MICRO_USD = 1 / MICRO_USD_PER_USD;
const LARGEST_USD_AMOUNT_WITH_A_SAFE_MICRO_USD_INTEGER = Math.floor(Number.MAX_SAFE_INTEGER / MICRO_USD_PER_USD);
const LONGEST_BUDGET_PERIOD_DAYS = 3650;
const KEY_SECRET_NOTE = 'This key is shown once and cannot be read again. Give it to the person or store it where they asked.';

const dateAsIsoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD.');
const keyIdFromListKeys = z.string().min(1).describe('The key_id phantom_list_keys returned.');
const usdAmount = z.number().min(ONE_MICRO_USD).max(LARGEST_USD_AMOUNT_WITH_A_SAFE_MICRO_USD_INTEGER);
const usdAmountOrNullToRemove = usdAmount.nullable().optional();

function structuredResult(data: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
}

const FAILED_WITHOUT_A_REASON = 'The call failed and gave no reason.';

function failureResult(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return { content: [{ type: 'text', text: message.trim() === '' ? FAILED_WITHOUT_A_REASON : message }], isError: true };
}

async function runTool(work: () => Promise<Record<string, unknown>>): Promise<CallToolResult> {
  try {
    return structuredResult(await work());
  } catch (error) {
    return failureResult(error);
  }
}

const WorkspaceViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  account_linked: z.boolean(),
  balance_usd: z.number(),
  billing_state: z.string().nullable(),
  held_usd: z.number(),
  access: z.array(z.object({ id: z.string(), kind: z.string(), expires_at: z.string().nullable(), created_at: z.string() })),
  keys: z.array(z.object({
    id: z.string(),
    name: z.string(),
    prefix: z.string(),
    is_active: z.boolean(),
    spent_usd: z.number(),
    limit_usd: z.number().nullable(),
    budget_usd: z.number().nullable(),
    rate_usd_per_min: z.number().nullable(),
    period_days: z.number().nullable(),
    expires_at: z.string(),
  })),
  charges: z.array(z.object({
    model: z.string(),
    why: z.string().nullable(),
    prompt_tokens: z.number(),
    completion_tokens: z.number(),
    cost_usd: z.number(),
    created_at: z.string(),
  })),
});

const KeySecretSchema = z.object({ api_key: z.string(), key_id: z.string() }).passthrough();
const KeyUpdatedSchema = z.object({ updated: z.boolean() }).passthrough();
const KeyRevokedSchema = z.object({ revoked: z.boolean() }).passthrough();
const SpendReportSchema = z.object({ scope: z.string(), total: z.object({ calls: z.number(), spent_usd: z.number() }).passthrough() }).passthrough();
const BillingStartSchema = z.object({ checkout_url: z.string() }).passthrough();
const BillingPortalSchema = z.object({ portal_url: z.string() }).passthrough();
const AccessRevokedSchema = z.object({ revoked: z.boolean() }).passthrough();
const WorkspaceDeletedSchema = z.object({ deleted: z.boolean() }).passthrough();

export function createPhantomMcpServer(workspace: WorkspaceClient): McpServer {
  const server = new McpServer({ name: 'phantom-mcp-server', version: VERSION });
  const loadWorkspaceView = () => workspace.call<WorkspaceView>('GET', '', WorkspaceViewSchema);

  server.registerTool(
    'phantom_get_balance',
    {
      title: 'Get Phantom balance',
      description:
        'Read the workspace balance: credit left in USD, whether billing is set up (billing_state), and USD held for requests in flight.',
      inputSchema: z.object({}).strict(),
      annotations: READS_ONLY,
    },
    () =>
      runTool(async () => {
        const view = await loadWorkspaceView();
        return {
          workspace_name: view.name,
          balance_usd: view.balance_usd,
          held_usd: view.held_usd,
          billing_state: view.billing_state,
          account_linked: view.account_linked,
        };
      }),
  );

  server.registerTool(
    'phantom_list_keys',
    {
      title: 'List Phantom keys',
      description:
        'List the workspace API keys with their name, prefix, active state, spend, and limits. A limit of null means none. The secret is not included.',
      inputSchema: z.object({}).strict(),
      annotations: READS_ONLY,
    },
    () =>
      runTool(async () => {
        const view = await loadWorkspaceView();
        return {
          keys: view.keys.map((key) => ({
            key_id: key.id,
            name: key.name,
            prefix: key.prefix,
            is_active: key.is_active,
            spent_usd: key.spent_usd,
            limit_usd: key.limit_usd,
            budget_usd: key.budget_usd,
            period_days: key.period_days,
            rate_usd_per_min: key.rate_usd_per_min,
            expires_at: key.expires_at,
          })),
        };
      }),
  );

  server.registerTool(
    'phantom_create_key',
    {
      title: 'Create a Phantom key',
      description:
        'Create an API key for the workspace and return its secret (api_key), shown once. Use limit_usd to cap its lifetime spend.',
      inputSchema: z
        .object({
          name: z.string().min(1).max(60).optional().describe('A name to tell the key apart, such as "My laptop".'),
          limit_usd: usdAmountOrNullToRemove.describe('Lifetime spend limit in USD. Leave out or null for no limit.'),
        })
        .strict(),
      annotations: CREATES_SOMETHING,
    },
    ({ name, limit_usd }) =>
      runTool(async () => {
        const created = await workspace.call<Record<string, unknown>>('POST', '/keys', KeySecretSchema, {
          ...(name === undefined ? {} : { name }),
          limit_usd: limit_usd ?? null,
        });
        return { ...created, note: KEY_SECRET_NOTE };
      }),
  );

  server.registerTool(
    'phantom_update_key_controls',
    {
      title: 'Change a Phantom key',
      description:
        'Change a key name or its limits. Send only what should change. A limit set to null is removed. limit_usd caps lifetime spend, budget_usd caps spend per period_days days, and rate_usd_per_min caps spend per minute.',
      inputSchema: z
        .object({
          key_id: keyIdFromListKeys,
          name: z.string().min(1).max(60).optional(),
          limit_usd: usdAmountOrNullToRemove,
          budget_usd: usdAmountOrNullToRemove,
          period_days: z.number().int().min(1).max(LONGEST_BUDGET_PERIOD_DAYS).nullable().optional(),
          rate_usd_per_min: usdAmountOrNullToRemove,
        })
        .strict(),
      annotations: CHANGES_SETTINGS,
    },
    ({ key_id, ...changes }) =>
      runTool(async () => {
        const body = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
        if (Object.keys(body).length === 0) {
          throw new CliError('Send at least one of name, limit_usd, budget_usd, period_days or rate_usd_per_min.', 'nothing_to_change');
        }
        await workspace.call('PATCH', `/keys/${encodeURIComponent(key_id)}`, KeyUpdatedSchema, body);
        return { updated: true, key_id, changes: body };
      }),
  );

  server.registerTool(
    'phantom_rotate_key',
    {
      title: 'Rotate a Phantom key',
      description:
        'Replace a key secret. The old secret stops working at once, so anything using it breaks until it gets the new one. Returns the new secret (api_key), shown once.',
      inputSchema: z.object({ key_id: keyIdFromListKeys }).strict(),
      annotations: DESTROYS_SOMETHING,
    },
    ({ key_id }) =>
      runTool(async () => {
        const rotated = await workspace.call<Record<string, unknown>>('POST', `/keys/${encodeURIComponent(key_id)}`, KeySecretSchema, { action: 'rotate' });
        return { ...rotated, note: KEY_SECRET_NOTE };
      }),
  );

  server.registerTool(
    'phantom_revoke_key',
    {
      title: 'Revoke a Phantom key',
      description: 'Revoke a key for good. Requests that use it fail from now on. Its past spend stays in the usage records.',
      inputSchema: z.object({ key_id: keyIdFromListKeys }).strict(),
      annotations: REVOKES_ONE_KEY,
    },
    ({ key_id }) =>
      runTool(async () => {
        await workspace.call('DELETE', `/keys/${encodeURIComponent(key_id)}`, KeyRevokedSchema);
        return { revoked: true, key_id };
      }),
  );

  server.registerTool(
    'phantom_get_spend',
    {
      title: 'Get Phantom spend',
      description:
        'Read what the workspace spent over a date range, in total and by key, by model and by day (UTC), with calls and tokens. Defaults to this month so far. A range covers at most 366 days.',
      inputSchema: z
        .object({
          from: dateAsIsoDay.optional().describe('First day, YYYY-MM-DD. Defaults to the first of the month.'),
          to: dateAsIsoDay.optional().describe('Last day, YYYY-MM-DD, not in the future. Defaults to today.'),
        })
        .strict(),
      annotations: READS_ONLY,
    },
    ({ from, to }) =>
      runTool(async () => {
        const range = new URLSearchParams();
        if (from) range.set('from', from);
        if (to) range.set('to', to);
        const query = range.size > 0 ? `?${range}` : '';
        return workspace.call<Record<string, unknown>>('GET', `/spend${query}`, SpendReportSchema);
      }),
  );

  server.registerTool(
    'phantom_list_recent_usage',
    {
      title: 'List recent Phantom usage',
      description:
        'List the latest requests, newest first: when, the model that answered, why the router chose it, tokens, and cost in USD. Prompt and completion text is never stored, so it is not here.',
      inputSchema: z
        .object({
          limit: z.number().int().min(1).max(MAX_RECENT_USAGE_ROWS).default(DEFAULT_RECENT_USAGE_ROWS).describe('How many rows, up to 50.'),
        })
        .strict(),
      annotations: READS_ONLY,
    },
    ({ limit }) =>
      runTool(async () => {
        const view = await loadWorkspaceView();
        return {
          requests: view.charges.slice(0, limit).map((charge) => ({
            at: charge.created_at,
            model: charge.model,
            why: charge.why,
            prompt_tokens: charge.prompt_tokens,
            completion_tokens: charge.completion_tokens,
            cost_usd: charge.cost_usd,
          })),
          shown: Math.min(limit, view.charges.length),
          available: view.charges.length,
        };
      }),
  );

  server.registerTool(
    'phantom_get_billing_link',
    {
      title: 'Get a Phantom billing link',
      description:
        'Get a Stripe link for the person to open in a browser: add_payment_method sets up pay as you go, manage_billing opens the billing portal. Needs a workspace that belongs to a Phantom account.',
      inputSchema: z.object({ purpose: z.enum(['add_payment_method', 'manage_billing']) }).strict(),
      annotations: CREATES_SOMETHING,
    },
    ({ purpose }) =>
      runTool(async () => {
        switch (purpose) {
          case 'add_payment_method': {
            try {
              const started = await workspace.call<{ checkout_url?: string }>('POST', '/billing/start', BillingStartSchema, {});
              return { purpose, url: started.checkout_url ?? null };
            } catch (error) {
              if (!(error instanceof PhantomApiError) || error.status !== 409) throw error;
              const portal = await workspace.call<{ portal_url?: string }>('POST', '/billing/portal', BillingPortalSchema, {});
              return { purpose: 'manage_billing' as const, url: portal.portal_url ?? null };
            }
          }
          case 'manage_billing': {
            const portal = await workspace.call<{ portal_url?: string }>('POST', '/billing/portal', BillingPortalSchema, {});
            return { purpose, url: portal.portal_url ?? null };
          }
          default: {
            const unreachable: never = purpose;
            return unreachable;
          }
        }
      }),
  );

  server.registerTool(
    'phantom_list_management_access',
    {
      title: 'List Phantom management access',
      description:
        'List what can manage this workspace: each phantom login on a computer (kind "device") and, on a workspace that belongs to a Phantom account, each recovery credential. A browser session is not listed here; revoke that from /keys. Includes the one this tool is using.',
      inputSchema: z.object({}).strict(),
      annotations: READS_ONLY,
    },
    () =>
      runTool(async () => {
        const view = await loadWorkspaceView();
        const visible = view.account_linked ? view.access.filter((entry) => entry.kind !== 'session') : view.access;
        return {
          access: visible.map((entry) => ({
            access_id: entry.id,
            kind: entry.kind,
            created_at: entry.created_at,
            expires_at: entry.expires_at,
          })),
        };
      }),
  );

  server.registerTool(
    'phantom_revoke_management_access',
    {
      title: 'Revoke Phantom management access',
      description:
        'Revoke one management access for good. Revoking the one this tool uses signs this computer out of management until the person runs phantom logout and phantom login.',
      inputSchema: z.object({ access_id: z.string().min(1).describe('The access_id phantom_list_management_access returned.') }).strict(),
      annotations: DESTROYS_SOMETHING,
    },
    ({ access_id }) =>
      runTool(async () => {
        const view = await loadWorkspaceView();
        const entry = view.access.find((access) => access.id === access_id);
        if (!entry) throw new CliError('No management access has that access_id. Run phantom_list_management_access.', 'management_access_not_found');
        if (view.account_linked && entry.kind === 'session') {
          throw new CliError('That is a browser session, which the dashboard keeps for /keys. Revoke it there, not from an agent.', 'management_access_browser_session');
        }
        await workspace.call('DELETE', `/access/${encodeURIComponent(access_id)}`, AccessRevokedSchema);
        return { revoked: true, access_id };
      }),
  );

  server.registerTool(
    'phantom_delete_workspace',
    {
      title: 'Delete the Phantom workspace',
      description:
        'Delete the workspace and stop all its keys. Payment and usage records stay. Refused while the workspace bills, still holds credit, or has a request or payment in flight, and then nothing is deleted. This cannot be undone. Pass the workspace name from phantom_get_balance as name, so a stale call cannot delete the wrong workspace.',
      inputSchema: z.object({ name: z.string().min(1).describe('The workspace name, exactly as phantom_get_balance returned it.') }).strict(),
      annotations: DESTROYS_SOMETHING,
    },
    ({ name }) =>
      runTool(async () => {
        const view = await loadWorkspaceView();
        if (view.name !== name) throw new CliError('That name does not match this workspace, so nothing was deleted. Use the name phantom_get_balance returns.', 'workspace_name_mismatch');
        const deleted = await workspace.call<Record<string, unknown>>('DELETE', '', WorkspaceDeletedSchema);
        return { deleted: true, ...deleted };
      }),
  );

  return server;
}
