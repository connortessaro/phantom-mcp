import { constants, openSync, readSync, fstatSync, closeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as z from 'zod/v4';
import { preset, reference } from "./simulator.mjs";
const reasons = {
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
// Only allowlisted numeric fields and enums cross the MCP boundary.
const schema = z.object({
    v: z.literal(2).optional(),
    picked: z.enum(['standard', 'frontier']),
    reason: z.string().transform((value) => (Object.hasOwn(reasons, value) ? value : 'unknown')),
    sensitivity: preset.optional(),
    held_requests: z.int().min(0).max(8).optional(),
    tokens: z.object({ in: count, out: count }).nullish(),
    ms: z.object({ total: count }).optional(),
    signals: z.object({ tool_calls: count.optional(), tool_errors_last_turn: count.optional() }).optional(),
    outcome: z.string().transform((value) => value === 'ok'),
});
const MAX_BYTES = 10 * 1024 * 1024;
function readLog(file) {
    let fd;
    try {
        fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return '';
        throw error;
    }
    try {
        const info = fstatSync(fd);
        if (!info.isFile() || info.size > MAX_BYTES + 65536)
            throw new Error('Unsupported log');
        const bytes = Buffer.alloc(info.size);
        const n = readSync(fd, bytes, 0, bytes.length, 0);
        return bytes.toString('utf8', 0, n);
    }
    finally {
        closeSync(fd);
    }
}
export function history(limit, env = process.env) {
    if (env.PHANTOM_MCP_HISTORY !== '1')
        return { error: 'History is disabled. Set PHANTOM_MCP_HISTORY=1 in the MCP server environment and restart to share routing statistics with your agent.' };
    const dir = join(env.PHANTOM_STATE_DIR || join(homedir(), '.config', 'phantom'), 'local');
    const records = [];
    let skipped = 0;
    try {
        for (const file of ['requests.jsonl', 'requests.1.jsonl']) {
            const log = readLog(join(dir, file));
            let end = log.length;
            while (end > 0 && records.length < limit) {
                const start = log.lastIndexOf('\n', end - 1) + 1;
                const line = log.slice(start, end);
                end = start - 1;
                if (!line.trim())
                    continue;
                try {
                    if (line.length > 65536)
                        throw new Error();
                    records.push(schema.parse(JSON.parse(line)));
                }
                catch {
                    skipped++;
                }
            }
            if (records.length === limit)
                break;
        }
    }
    catch {
        return { error: 'Cannot read the local request log safely.' };
    }
    return { records, skipped };
}
export function inspect(limit, detail, env = process.env) {
    const data = history(limit, env);
    if (!data.records)
        return data;
    const { records, skipped } = data;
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
