import * as z from 'zod/v4';
import { inspect } from "./history.mjs";
import { answer, createSimulationServer, readOnly } from "./server.mjs";
export function createLocalServer() {
    const server = createSimulationServer();
    for (const detail of [true, false]) {
        server.registerTool(detail ? 'explain_routing' : 'analyze_workload', {
            description: detail
                ? 'Explain recent local CLI decisions, newest first. Requires local history opt-in.'
                : 'Summarize local Frontier use, holds, latency and measured tokens. Requires local history opt-in.',
            inputSchema: z.strictObject({
                limit: z
                    .int()
                    .min(1)
                    .max(detail ? 30 : 10000)
                    .default(detail ? 5 : 500),
            }),
            annotations: readOnly,
        }, ({ limit }) => answer(inspect(limit, detail)));
    }
    return server;
}
