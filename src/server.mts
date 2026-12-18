import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { firstSentenceOf, TOPIC_IDS, type Topic, type TopicId } from './topics.mts';
import { VERSION } from './version.mts';

const READS_BUNDLED_TEXT = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const TopicListSchema = z.object({
  topics: z.array(z.object({ topic: z.enum(TOPIC_IDS), title: z.string(), summary: z.string() })),
});

export function createPhantomInfoServer(topics: Readonly<Record<TopicId, Topic>>): McpServer {
  const listing = { topics: TOPIC_IDS.map((topic) => ({ topic, title: topics[topic].title, summary: topics[topic].summary })) };
  const topicIdsWithFirstSentences = listing.topics.map(({ topic, summary }) => `${topic}: ${firstSentenceOf(summary)}`).join(' ');
  const server = new McpServer({ name: 'phantom', version: VERSION });

  server.registerTool(
    'phantom_list_topics',
    {
      title: 'List PHANTOM topics',
      description: 'List the PHANTOM topics phantom_read_topic returns, each with a title and a one-line summary.',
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
      description: `Read one topic about PHANTOM as Markdown. ${topicIdsWithFirstSentences}`,
      inputSchema: z.object({ topic: z.enum(TOPIC_IDS).describe('A topic id from phantom_list_topics.') }).strict(),
      annotations: READS_BUNDLED_TEXT,
    },
    ({ topic }): CallToolResult => ({ content: [{ type: 'text', text: topics[topic].markdown }] }),
  );

  return server;
}
