// docs: Proof of what the key and usage tools send and return. Whatever amount or period an agent passes, including NaN, infinities, denormals and huge values, every request body is one Phantom's server accepts. An update sends exactly the fields supplied, so against a model of the server it changes those fields and no others, and twice is the same as once. Create sends the name only when given and a limit that is null when none is. Recent usage is the newest rows in order, cut to the limit. Spend sends exactly the dates given
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { closeAllAgents, connectAgent } from '../helpers/agent.ts';
import { cleanDirs } from '../helpers/env.ts';
import { workspaceThatRecordsRequests, workspaceServerModel, workspaceViewFixture } from '../helpers/stand-in-workspace.ts';
import type { WorkspaceChargeView } from '../../src/mcp/workspace-client.mts';

const realFetch = globalThis.fetch;
afterEach(async () => {
  await closeAllAgents();
  globalThis.fetch = realFetch;
  cleanDirs();
});

const MICRO = 1_000_000;
const ONE_MICRO_USD = 1 / MICRO;
const LARGEST_AMOUNT_IN_USD = Math.floor(Number.MAX_SAFE_INTEGER / MICRO);
const serverAcceptsAmount = (value: unknown) =>
  value === null || (typeof value === 'number' && Number.isFinite(value) && value > 0 && Math.round(value * MICRO) >= 1 && Number.isSafeInteger(Math.round(value * MICRO)));
const serverAcceptsPeriodDays = (value: unknown) => value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 3650);
const serverAcceptsEveryField = (body: Record<string, unknown>) =>
  (['limit_usd', 'budget_usd', 'rate_usd_per_min'] as const).every((field) => !(field in body) || serverAcceptsAmount(body[field])) &&
  (!('period_days' in body) || serverAcceptsPeriodDays(body.period_days));

const anyNumberAnAgentMightSend = fc.oneof(
  fc.double(),
  fc.double({ min: 0, max: 1e-5, noNaN: true }),
  fc.double({ min: 1e9, max: 1e17, noNaN: true }),
  fc.integer({ min: -5, max: 4000 }),
  fc.constantFrom(0, -0, 1e-9, 5e-7, 1e-6, 0.01, 0.5, 1, 25, 9007199254, 9007199255, 1e12, 1e300, Number.MAX_VALUE, Number.MIN_VALUE, Number.MAX_SAFE_INTEGER, Number.EPSILON),
);
const anAmountOrNullToRemove = fc.oneof(fc.constant(null), anyNumberAnAgentMightSend);
const aPeriodOrNull = fc.oneof(fc.constant(null), anyNumberAnAgentMightSend);
const aKeyName = fc.string({ minLength: 1, maxLength: 60 });

const anUpdateOfKeyLaptop = fc.record(
  { name: aKeyName, limit_usd: anAmountOrNullToRemove, budget_usd: anAmountOrNullToRemove, period_days: aPeriodOrNull, rate_usd_per_min: anAmountOrNullToRemove },
  { requiredKeys: [] },
);

const aReasonableAmount = fc.double({ min: ONE_MICRO_USD, max: LARGEST_AMOUNT_IN_USD, noNaN: true });
const aReasonablePeriod = fc.integer({ min: 1, max: 3650 });

describe('amounts and periods the agent sends', () => {
  it('update sends only bodies the server accepts, whatever number was passed', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(anUpdateOfKeyLaptop, async (changes) => {
        stand.forgetRequests();
        await agent.callTool('phantom_update_key_controls', { key_id: 'key_laptop', ...changes });
        for (const request of stand.requests) expect(serverAcceptsEveryField(request.body as Record<string, unknown>), JSON.stringify(changes)).toBe(true);
      }),
      { examples: [[{ limit_usd: 1e-9 }], [{ limit_usd: 1e300 }], [{ budget_usd: 1e-7 }], [{ period_days: 100000 }], [{ rate_usd_per_min: Number.MIN_VALUE }]] },
    );
  });

  it('create sends only a limit the server accepts, whatever number was passed', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(anAmountOrNullToRemove, async (limit_usd) => {
        stand.forgetRequests();
        await agent.callTool('phantom_create_key', { limit_usd });
        for (const request of stand.requests) expect(serverAcceptsEveryField(request.body as Record<string, unknown>), String(limit_usd)).toBe(true);
      }),
      { examples: [[1e-9], [1e300]] },
    );
  });

  const everyAmountFieldAndPeriod = (limit_usd: number, budget_usd: number, rate_usd_per_min: number, period_days: number) => ({ limit_usd, budget_usd, rate_usd_per_min, period_days });

  it('every amount from one micro-USD to the largest the server can store, and every period from 1 to 3650 days, is sent as given', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    const anAcceptedAmount = fc.oneof(fc.double({ min: ONE_MICRO_USD, max: LARGEST_AMOUNT_IN_USD, noNaN: true }), fc.constantFrom(ONE_MICRO_USD, 0.005, 0.01, 1, LARGEST_AMOUNT_IN_USD));
    const anAcceptedPeriod = fc.oneof(fc.integer({ min: 1, max: 3650 }), fc.constantFrom(1, 2, 3649, 3650));
    await fc.assert(
      fc.asyncProperty(anAcceptedAmount, anAcceptedAmount, anAcceptedAmount, anAcceptedPeriod, async (limit_usd, budget_usd, rate_usd_per_min, period_days) => {
        stand.forgetRequests();
        const arguments_ = everyAmountFieldAndPeriod(limit_usd, budget_usd, rate_usd_per_min, period_days);
        const answer = await agent.callTool('phantom_update_key_controls', { key_id: 'key_laptop', ...arguments_ });
        expect(answer.isError, JSON.stringify(arguments_)).not.toBe(true);
        expect(stand.requests.map((request) => request.body)).toEqual([arguments_]);
        expect(serverAcceptsEveryField(arguments_)).toBe(true);
      }),
      { examples: [[ONE_MICRO_USD, 0.005, LARGEST_AMOUNT_IN_USD, 1], [LARGEST_AMOUNT_IN_USD, ONE_MICRO_USD, 0.005, 3650]] },
    );
  });

  it.each([
    ['an amount below one micro-USD', { limit_usd: 9.99e-7 }],
    ['an amount of zero', { budget_usd: 0 }],
    ['a negative amount', { rate_usd_per_min: -1 }],
    ['an amount above the largest the server can store', { limit_usd: LARGEST_AMOUNT_IN_USD + 1 }],
    ['a period of 0 days', { period_days: 0 }],
    ['a period of 3651 days', { period_days: 3651 }],
    ['a period that is not a whole number of days', { period_days: 1.5 }],
  ])('refuses %s before any request, with an answer that names the limit', async (_what, changes) => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    const answer = await agent.callTool('phantom_update_key_controls', { key_id: 'key_laptop', ...changes });
    expect(answer.isError).toBe(true);
    expect(answer.content[0].text).toMatch(/Too small|Too big|expected/);
    expect(stand.requests).toEqual([]);
  });
});

describe('update changes the fields supplied and no others', () => {
  const anUpdateInTheEverydayRange = fc
    .record(
      { name: aKeyName, limit_usd: fc.oneof(fc.constant(null), aReasonableAmount), budget_usd: fc.oneof(fc.constant(null), aReasonableAmount), period_days: fc.oneof(fc.constant(null), aReasonablePeriod), rate_usd_per_min: fc.oneof(fc.constant(null), aReasonableAmount) },
      { requiredKeys: [] },
    )
    .filter((changes) => Object.keys(changes).length > 0);

  it('sends the supplied fields as the whole body, and reports them as the change', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(anUpdateInTheEverydayRange, async (changes) => {
        stand.forgetRequests();
        const answer = await agent.callTool('phantom_update_key_controls', { key_id: 'key_laptop', ...changes });
        expect(stand.requests.map((request) => request.body)).toEqual([changes]);
        expect(answer.structuredContent).toEqual({ updated: true, key_id: 'key_laptop', changes });
      }),
    );
  });

  it('on the server model, sets the supplied fields, leaves every other field and key alone, and twice is the same as once', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    const otherKey = { ...workspaceViewFixture().keys[0], id: 'key_other', name: 'Other', limit_usd: 3, budget_usd: 2, period_days: 7, rate_usd_per_min: 0.5 };
    await fc.assert(
      fc.asyncProperty(anUpdateInTheEverydayRange, async (changes) => {
        const server = workspaceServerModel(workspaceViewFixture({ keys: [{ ...workspaceViewFixture().keys[0], budget_usd: 9, period_days: 30, rate_usd_per_min: 1 }, otherKey] }));
        stand.answerWith(server.answer);
        const before = server.current().view;
        await agent.callTool('phantom_update_key_controls', { key_id: 'key_laptop', ...changes });
        const afterOnce = server.current().view;
        expect(afterOnce.keys.find((key) => key.id === 'key_laptop')).toEqual({ ...before.keys[0], ...changes });
        expect(afterOnce.keys.find((key) => key.id === 'key_other')).toEqual(otherKey);
        expect({ ...afterOnce, keys: [] }).toEqual({ ...before, keys: [] });
        await agent.callTool('phantom_update_key_controls', { key_id: 'key_laptop', ...changes });
        expect(server.current().view).toEqual(afterOnce);
      }),
    );
  });

  it('with nothing to change, sends no request and says so', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    const answer = await agent.callTool('phantom_update_key_controls', { key_id: 'key_laptop' });
    expect(answer.isError).toBe(true);
    expect(answer.content[0].text).toContain('Send at least one of');
    expect(stand.requests).toEqual([]);
  });

  it('revoking twice is the same as revoking once, and leaves the other keys active', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    const server = workspaceServerModel(workspaceViewFixture({ keys: [workspaceViewFixture().keys[0], { ...workspaceViewFixture().keys[0], id: 'key_other' }] }));
    stand.answerWith(server.answer);
    const firstAnswer = await agent.callTool('phantom_revoke_key', { key_id: 'key_laptop' });
    const afterOnce = server.current();
    const secondAnswer = await agent.callTool('phantom_revoke_key', { key_id: 'key_laptop' });
    expect(secondAnswer).toEqual(firstAnswer);
    expect(server.current()).toEqual(afterOnce);
    expect(afterOnce.view.keys.map((key) => [key.id, key.is_active])).toEqual([['key_laptop', false], ['key_other', true]]);
  });
});

describe('create and rotate', () => {
  it('create sends the name only when given, and a limit that is null when none is', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    const aCreateTheServerAccepts = fc
      .record({ name: aKeyName, limit_usd: fc.oneof(fc.constant(null), aReasonableAmount) }, { requiredKeys: [] })
      .filter((args) => serverAcceptsAmount(args.limit_usd ?? null));
    await fc.assert(
      fc.asyncProperty(aCreateTheServerAccepts, async (args) => {
        stand.forgetRequests();
        stand.answerWith(workspaceServerModel().answer);
        const answer = await agent.callTool('phantom_create_key', args);
        expect(stand.requests.map((request) => request.body)).toEqual([{ ...('name' in args ? { name: args.name } : {}), limit_usd: args.limit_usd ?? null }]);
        expect(answer.structuredContent?.api_key).toMatch(/^sk-phantom-created-/);
        expect(answer.structuredContent?.note).toContain('shown once');
      }),
    );
  });

  it('rotate sends the rotate action alone, and returns the new secret with the shown-once note', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    const answer = await agent.callTool('phantom_rotate_key', { key_id: 'key_laptop' });
    expect(stand.requests.map((request) => [request.method, request.body])).toEqual([['POST', { action: 'rotate' }]]);
    expect(answer.structuredContent).toMatchObject({ api_key: 'sk-phantom-rotated-1', key_id: 'key_rotated_1' });
    expect(answer.structuredContent?.note).toContain('shown once');
  });
});

describe('recent usage and spend', () => {
  const aCharge = (position: number): WorkspaceChargeView => ({ model: `model-${position}`, why: position % 2 ? null : `why-${position}`, prompt_tokens: position, completion_tokens: position * 2, cost_usd: position / 100, created_at: `2026-12-${String((position % 28) + 1).padStart(2, '0')}T00:00:00Z` });

  it('lists the newest rows first, in the order the server gave, cut to the limit, and says how many it shows and has', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 60 }), fc.option(fc.integer({ min: 1, max: 50 }), { nil: undefined }), async (available, requestedLimit) => {
        const charges = Array.from({ length: available }, (_unused, position) => aCharge(position));
        stand.answerWith(workspaceServerModel(workspaceViewFixture({ charges })).answer);
        const answer = await agent.callTool('phantom_list_recent_usage', requestedLimit === undefined ? {} : { limit: requestedLimit });
        const limit = requestedLimit ?? 20;
        const rows = (answer.structuredContent as { requests: { model: string }[]; shown: number; available: number }).requests;
        expect(rows.map((row) => row.model)).toEqual(charges.slice(0, limit).map((charge) => charge.model));
        expect(answer.structuredContent).toMatchObject({ shown: Math.min(limit, available), available });
        expect(rows).toHaveLength(Math.min(limit, available));
      }),
    );
  });

  it('refuses a limit outside 1 to 50 or not a whole number, without a request', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.integer({ max: 0 }), fc.integer({ min: 51 }), fc.double({ noInteger: true }), fc.string()), async (limit) => {
        stand.forgetRequests();
        const answer = await agent.callTool('phantom_list_recent_usage', { limit });
        expect(answer.isError).toBe(true);
        expect(stand.requests).toEqual([]);
      }),
    );
  });

  it('spend sends exactly the dates supplied, and refuses text that is not a date before any request', async () => {
    const stand = workspaceThatRecordsRequests();
    const agent = await connectAgent(stand.workspace);
    const anIsoDay = fc.integer({ min: 0, max: 3000 }).map((days) => new Date(Date.UTC(2020, 0, 1) + days * 86_400_000).toISOString().slice(0, 10));
    const aDateOrSomethingElse = fc.oneof(anIsoDay, fc.string({ unit: 'binary', maxLength: 14 }), fc.constantFrom('2026-12-01&to=2020-01-01', '2026-12-01#', '2026-12-01\n', '２０２６-12-01', '2026-1-1'));
    const looksLikeADate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text);
    await fc.assert(
      fc.asyncProperty(fc.record({ from: aDateOrSomethingElse, to: aDateOrSomethingElse }, { requiredKeys: [] }), async (args) => {
        stand.forgetRequests();
        const answer = await agent.callTool('phantom_get_spend', args);
        const supplied = Object.entries(args);
        if (supplied.every(([, value]) => looksLikeADate(value))) {
          expect(answer.isError).not.toBe(true);
          expect(stand.requests).toHaveLength(1);
          expect([...new URLSearchParams(stand.requests[0].effectiveSearch)]).toEqual(supplied);
        } else {
          expect(answer.isError).toBe(true);
          expect(stand.requests).toEqual([]);
        }
      }),
    );
  });
});
