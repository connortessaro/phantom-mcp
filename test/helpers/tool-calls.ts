import fc from 'fast-check';
import { WORKSPACE_NAME } from './stand-in-workspace.ts';

export const TOOL_NAMES = [
  'phantom_get_balance',
  'phantom_list_keys',
  'phantom_create_key',
  'phantom_update_key_controls',
  'phantom_rotate_key',
  'phantom_revoke_key',
  'phantom_get_spend',
  'phantom_list_recent_usage',
  'phantom_get_billing_link',
  'phantom_list_management_access',
  'phantom_revoke_management_access',
  'phantom_delete_workspace',
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

export type ToolCall = { tool: ToolName; args: Record<string, unknown>; listedAccessIds: string[] };

export const DOT_SEGMENT_SPELLINGS = ['.', '..', '%2e', '%2E', '%2e%2e', '.%2e', '%2e.', '%2E%2E'];

export const anyUtf16String = fc.array(fc.integer({ min: 0, max: 0xffff }), { maxLength: 8 }).map((codeUnits) => String.fromCharCode(...codeUnits));

export const adversarialIdentifier = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...DOT_SEGMENT_SPELLINGS, '/', '..%2f', 'a/../..', '?', '#', '\\', ' ', '%', 'key_laptop') },
  { weight: 3, arbitrary: fc.string({ unit: 'binary', minLength: 1, maxLength: 24 }) },
  { weight: 1, arbitrary: anyUtf16String.filter((identifier) => identifier.length > 0) },
);

const isoDay = fc.integer({ min: 0, max: 3000 }).map((daysSinceStart) => new Date(Date.UTC(2020, 0, 1) + daysSinceStart * 86_400_000).toISOString().slice(0, 10));
const isoDayOrAnyText = fc.oneof(isoDay, fc.string({ unit: 'binary', maxLength: 12 }));

function toolCall(tool: ToolName, args: fc.Arbitrary<Record<string, unknown>>): fc.Arbitrary<ToolCall> {
  return args.map((chosen) => ({ tool, args: chosen, listedAccessIds: tool === 'phantom_revoke_management_access' ? [String(chosen.access_id)] : [] }));
}

export const anyToolCall: fc.Arbitrary<ToolCall> = fc.oneof(
  toolCall('phantom_get_balance', fc.constant({})),
  toolCall('phantom_list_keys', fc.constant({})),
  toolCall('phantom_list_management_access', fc.constant({})),
  toolCall('phantom_list_recent_usage', fc.record({ limit: fc.integer({ min: -2, max: 60 }) }, { requiredKeys: [] })),
  toolCall('phantom_create_key', fc.record({ name: fc.string({ unit: 'binary', maxLength: 70 }), limit_usd: fc.oneof(fc.constant(null), fc.double()) }, { requiredKeys: [] })),
  toolCall('phantom_update_key_controls', fc.record({ key_id: adversarialIdentifier, name: fc.string({ minLength: 1, maxLength: 60 }) })),
  toolCall('phantom_rotate_key', fc.record({ key_id: adversarialIdentifier })),
  toolCall('phantom_revoke_key', fc.record({ key_id: adversarialIdentifier })),
  toolCall('phantom_get_spend', fc.record({ from: isoDayOrAnyText, to: isoDayOrAnyText }, { requiredKeys: [] })),
  toolCall('phantom_get_billing_link', fc.record({ purpose: fc.constantFrom('add_payment_method', 'manage_billing', 'something_else') })),
  toolCall('phantom_revoke_management_access', fc.record({ access_id: adversarialIdentifier })),
  toolCall('phantom_delete_workspace', fc.record({ name: fc.oneof(fc.constant(WORKSPACE_NAME), fc.string({ unit: 'binary', maxLength: 12 })) })),
);

export const ARGUMENTS_THAT_PASS_THE_SCHEMA: Record<ToolName, Record<string, unknown>> = {
  phantom_get_balance: {},
  phantom_list_keys: {},
  phantom_create_key: { name: 'My laptop', limit_usd: 5 },
  phantom_update_key_controls: { key_id: 'key_laptop', name: 'renamed' },
  phantom_rotate_key: { key_id: 'key_laptop' },
  phantom_revoke_key: { key_id: 'key_laptop' },
  phantom_get_spend: { from: '2026-12-01', to: '2026-12-15' },
  phantom_list_recent_usage: { limit: 5 },
  phantom_get_billing_link: { purpose: 'manage_billing' },
  phantom_list_management_access: {},
  phantom_revoke_management_access: { access_id: 'acc_device' },
  phantom_delete_workspace: { name: WORKSPACE_NAME },
};
