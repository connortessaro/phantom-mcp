import { simulate, simulationInput, reference } from './simulator.mts';
import { inspect } from './history.mts';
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

  const answer = (value: object): CallToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value) }], ...('error' in value && { isError: true }) });
  server.registerTool(
    'simulate_routing',
    {
      description: 'Run synthetic tool steps through the bundled public Rust router on Balanced, Conservative and Strict. No model calls or prompt input.',
      inputSchema: simulationInput,
      annotations: READS_BUNDLED_TEXT,
    },
    (input) => answer(simulate(input)),
  );
  server.registerTool(
    'explain_algorithm',
    {
      description: 'Read how the router scores signals, applies overrides and keeps Frontier active.',
      inputSchema: z.object({}).strict(),
      annotations: READS_BUNDLED_TEXT,
    },
    () => answer({ revision: reference.router, presets: reference.presets, guide: topics.router.markdown }),
  );
  server.registerTool(
    'search_knowledge',
    {
      description: 'Search the bundled PHANTOM guides for matching lines.',
      inputSchema: z.object({ query: z.string().trim().min(1).max(100) }).strict(),
      annotations: READS_BUNDLED_TEXT,
    },
    ({ query }) =>
      answer({
        matches: TOPIC_IDS.flatMap((topic) =>
          topics[topic].markdown
            .split('\n')
            .filter((line) => line.toLowerCase().includes(query.toLowerCase()))
            .map((line) => ({ topic, line })),
        ).slice(0, 12),
      }),
  );
  for (const detail of [true, false]) {
    server.registerTool(
      detail ? 'explain_routing' : 'analyze_workload',
      {
        description: detail
          ? 'Explain recent local CLI decisions, newest first. Requires explicit local history opt-in.'
          : 'Summarize local Frontier use, holds, latency and measured tokens. Requires explicit history opt-in. Cannot infer spend.',
        inputSchema: z
          .object({
            limit: z
              .int()
              .min(1)
              .max(detail ? 30 : 10000)
              .default(detail ? 5 : 500),
          })
          .strict(),
        annotations: READS_BUNDLED_TEXT,
      },
      ({ limit }) => answer(inspect(limit, detail)),
    );
  }
  return server;
}
