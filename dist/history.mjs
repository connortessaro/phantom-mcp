import { constants, openSync, readSync, fstatSync, closeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as z from 'zod/v4';
import { analyze, sharedRecord } from "./analysis.mjs";
// Discard provider, account, message and identifier fields before leaving the local reader.
const schema = sharedRecord.strip().extend({
    reason: z.string().transform((value) => sharedRecord.shape.reason.safeParse(value).data ?? 'unknown'),
    outcome: z.string().transform((value) => value === 'ok'),
    tokens: sharedRecord.shape.tokens.unwrap().unwrap().strip().nullish(),
    ms: sharedRecord.shape.ms.unwrap().strip().optional(),
    signals: sharedRecord.shape.signals.unwrap().strip().optional(),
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
    return analyze(data.records, detail, data.skipped);
}
