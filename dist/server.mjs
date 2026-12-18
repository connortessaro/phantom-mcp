import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { TOPIC_IDS } from "./topics.mjs";
import { VERSION } from "./version.mjs";
const READS_BUNDLED_TEXT = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const TopicListSchema = z.object({
    topics: z.array(z.object({ topic: z.enum(TOPIC_IDS), title: z.string(), summary: z.string() })),
});
function topicsById(topics) {
    const byId = new Map(topics.map((topic) => [topic.topic, topic]));
    const missing = TOPIC_IDS.filter((id) => !byId.has(id));
    if (missing.length > 0 || byId.size !== topics.length) {
        throw new Error(`Pass each topic once. Missing: ${missing.join(', ') || 'none'}; given ${topics.length} for ${byId.size} ids.`);
    }
    return byId;
}
export function createPhantomInfoServer(topics) {
    const byId = topicsById(topics);
    const listing = { topics: TOPIC_IDS.map((id) => byId.get(id)).map(({ topic, title, summary }) => ({ topic, title, summary })) };
    const server = new McpServer({ name: 'phantom', version: VERSION });
    server.registerTool('phantom_list_topics', {
        title: 'List Phantom topics',
        description: 'List the topics phantom_read_topic returns, each with a title and a one-line summary. They cover Phantom, its System One model, the Standard and Frontier tiers, the tier router and its score, how one request is routed and what each reason means, the Phantom CLI, the API, and where keys and data go.',
        inputSchema: z.object({}).strict(),
        outputSchema: TopicListSchema,
        annotations: READS_BUNDLED_TEXT,
    }, () => ({ content: [{ type: 'text', text: JSON.stringify(listing, null, 2) }], structuredContent: listing }));
    server.registerTool('phantom_read_topic', {
        title: 'Read a Phantom topic',
        description: 'Read one topic about Phantom as Markdown. overview: what Phantom is and its parts. router: the tier router, its score, presets, overrides and hold. request-flow: one request end to end and every reason code. cli: install, commands, environment variables. api: the routes the CLI calls. privacy: keys, logs and shared traces.',
        inputSchema: z.object({ topic: z.enum(TOPIC_IDS).describe('A topic id from phantom_list_topics.') }).strict(),
        annotations: READS_BUNDLED_TEXT,
    }, ({ topic }) => ({ content: [{ type: 'text', text: byId.get(topic).markdown }] }));
    return server;
}
