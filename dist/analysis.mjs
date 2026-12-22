import * as z from 'zod/v4';
import { preset, reference } from "./simulator.mjs";
const reasons = {
    'retry-choice': 'The user chose this tier for a retry after a failed check.',
    'router:override': 'A critical error, repeated failure or compaction triggered an override.',
    'router:dimensions': 'The signal score crossed the preset threshold.',
    'router:capable_hold': 'An earlier escalation kept this request on Frontier.',
    'router:fall_open': 'No signal crossed the threshold.',
    'router:unavailable': 'Routing was unavailable.',
    'said-failed': 'The user reported a failed attempt.',
    'agent-failed': 'The agent reported a failed attempt.',
    'too-large': 'The request exceeded the move-up size limit.',
    helper: 'The request came from a helper agent.',
    image: 'The model needed image support.',
    unknown: 'The log does not identify a known routing reason.',
};
const count = z.int().min(0).max(1e10);
// No free text or extra fields at any depth. Only these statistics can cross the wire.
export const sharedRecord = z.strictObject({
    v: z.literal(2).optional(),
    picked: z.enum(['standard', 'frontier']),
    reason: z.enum(Object.keys(reasons)),
    sensitivity: preset.optional(),
    held_requests: z.int().min(0).max(8).optional(),
    tokens: z.strictObject({ in: count, out: count }).nullish(),
    ms: z.strictObject({ total: count }).optional(),
    signals: z.strictObject({ tool_calls: count.optional(), tool_errors_last_turn: count.optional() }).optional(),
    outcome: z.boolean(),
});
export function analyze(records, detail, skipped = 0) {
    if (!records.length)
        return { requests: 0, skipped, notice: 'No supported requests found in the local log.' };
    if (detail)
        return { skipped, newestFirst: records.map(({ outcome, ...r }) => ({ ...r, successful: outcome, explanation: reasons[r.reason] })) };
    const measured = records.flatMap((r) => (r.tokens ? [r.tokens] : []));
    const durations = records.flatMap((r) => (r.ms ? [r.ms.total] : [])).sort((a, b) => a - b);
    const frontier = records.filter((r) => r.picked === 'frontier');
    const held = frontier.filter((r) => r.reason === 'router:capable_hold');
    const byPreset = preset.options.map((name) => ({
        preset: name,
        requests: records.filter((r) => r.sensitivity === name).length,
        heldOnFrontier: held.filter((r) => r.sensitivity === name).length,
        currentHoldLength: reference.presets[name].capableHoldTurns,
    }));
    const advice = held.some((r) => r.sensitivity === 'strict' || r.sensitivity === 'conservative')
        ? 'Compare Balanced in simulate_routing. It holds Frontier for fewer requests. Check task outcomes before changing your preset.'
        : measured.length < records.length
            ? 'Some requests lack usage. Check provider reporting before estimating costs.'
            : 'Use explain_routing to inspect recent decisions.';
    return {
        requests: records.length,
        skipped,
        frontier: frontier.length,
        frontierPercent: Math.round((100 * frontier.length) / records.length),
        heldOnFrontier: held.length,
        byPreset,
        failed: records.filter((r) => !r.outcome).length,
        measuredRequests: measured.length,
        tokens: measured.length ? { in: measured.reduce((n, t) => n + t.in, 0), out: measured.reduce((n, t) => n + t.out, 0) } : null,
        medianMs: durations[Math.floor((durations.length - 1) / 2)] ?? null,
        advice,
        scope: 'Last recorded requests. Missing preset data is excluded from preset counts. Logs cannot replay prompts or establish savings.',
    };
}
