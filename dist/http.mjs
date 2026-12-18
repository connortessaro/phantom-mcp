import { createMcpHandler } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { analyze, sharedRecord } from "./analysis.mjs";
import { answer, createSimulationServer, readOnly } from "./server.mjs";
function createAnalysisServer() {
    const server = createSimulationServer();
    for (const detail of [true, false]) {
        server.registerTool(detail ? 'explain_routing' : 'analyze_workload', {
            description: (detail ? 'Explain routing decisions, newest first.' : 'Summarize Frontier holds, latency and measured tokens.') +
                ' Use only filtered records the user chose to share for this request. Never read log files or send raw logs.',
            inputSchema: z.strictObject({
                records: z
                    .array(sharedRecord)
                    .min(1)
                    .max(detail ? 30 : 500),
            }),
            annotations: readOnly,
        }, ({ records }) => answer(analyze(records, detail)));
    }
    return server;
}
// The SDK creates a fresh server for each request. The handlers share no user data.
const options = { responseMode: 'json', maxRequestBodySize: 192 * 1024, maxSubscriptions: 0, logger: {} };
const simulation = createMcpHandler(createSimulationServer, options);
const analysis = createMcpHandler(createAnalysisServer, options);
export async function handleMcpRequest(request) {
    const origin = request.headers.get('origin');
    if (origin !== null && origin !== 'https://phantom.codes')
        return new Response(null, { status: 403 });
    if (request.method !== 'POST')
        return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    // Consent lives in the client's connection settings, outside model-generated tool arguments.
    const handler = request.headers.get('x-phantom-share-history') === '1' ? analysis : simulation;
    return handler.fetch(request);
}
