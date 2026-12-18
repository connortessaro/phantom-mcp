import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { TOPIC_IDS, type Topic, type TopicId } from './topics.mts';
import { VERSION } from './version.mts';

const READS_BUNDLED_TEXT = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const TopicListSchema = z.object({
  topics: z.array(z.object({ topic: z.enum(TOPIC_IDS), title: z.string(), summary: z.string() })),
});

export function createPhantomInfoServer(topics: Readonly<Record<TopicId, Topic>>): McpServer {
  const listing = { topics: TOPIC_IDS.map((topic) => ({ topic, title: topics[topic].title, summary: topics[topic].summary })) };
  const server = new McpServer({ name: 'phantom', version: VERSION });

  server.registerTool(
    'phantom_list_topics',
    {
      title: 'List PHANTOM topics',
      description:
        'List the topics phantom_read_topic returns, each with a title and a one-line summary. They cover PHANTOM, its System One model, the Standard and Frontier tiers, the tier router and its score, how one request is routed and what each reason means, the PHANTOM CLI, the API, and where keys and data go.',
      inputSchema: z.object({}).strict(),
      outputSchema: TopicListSchema,
      annotations: READS_BUNDLED_TEXT,
    },
    (): CallToolResult => ({ content: [{ type: 'text', text: JSON.stringify(listing, null, 2) }], structuredContent: listing }),
  );

  server.registerTool(
    'phantom_read_topic',
    {
      title: 'Read a PHANTOM topic',
      description:
        'Read one topic about PHANTOM as Markdown. overview: what PHANTOM is and its parts. router: the tier router, its score, presets, overrides and hold. request-flow: one request end to end and every reason code. cli: install, commands, environment variables. api: the routes the CLI calls. privacy: keys, logs and shared traces.',
      inputSchema: z.object({ topic: z.enum(TOPIC_IDS).describe('A topic id from phantom_list_topics.') }).strict(),
      annotations: READS_BUNDLED_TEXT,
    },
    ({ topic }): CallToolResult => ({ content: [{ type: 'text', text: topics[topic].markdown }] }),
  );

  return server;
}
