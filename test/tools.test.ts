import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { firstSentenceOf, TOPIC_IDS, TOPICS_FOLDER, type TopicId } from '../src/topics.mts';
import { connectAgent, type ProtocolReply, type ToolAnswer } from './helpers/agent.ts';

type Listing = { topics: { topic: string; title: string; summary: string }[] };

let agent: Awaited<ReturnType<typeof connectAgent>>;
beforeEach(async () => (agent = await connectAgent()));
afterEach(() => agent.close());

const READS_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const fileText = (topic: TopicId) => readFileSync(new URL(`${topic}.md`, TOPICS_FOLDER), 'utf8');
const topicFilesOnDisk = () =>
  readdirSync(fileURLToPath(TOPICS_FOLDER))
    .filter((name) => name.endsWith('.md'))
    .map((name) => name.slice(0, -'.md'.length))
    .sort();
const answerOf = (reply: ProtocolReply) => reply.result as ToolAnswer;
const listing = async () => answerOf(await agent.callTool('phantom_list_topics')).structuredContent as Listing;
const readTool = async () => (await agent.listTools()).find((tool) => tool.name === 'phantom_read_topic')!;
const README = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const firstCellsOfReadmeTableUnder = (heading: string) => {
  const section = README.split(/^## /m).find((part) => part.startsWith(`${heading}\n`));
  if (section === undefined) throw new Error(`README.md has no "## ${heading}" section.`);
  return [...section.matchAll(/^\| `([^`]+)` \|/gm)].map(([, firstCell]) => firstCell);
};

describe('the tools', () => {
  it('are phantom_list_topics and phantom_read_topic, and both only read', async () => {
    const tools = await agent.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(['phantom_list_topics', 'phantom_read_topic']);
    for (const tool of tools) expect(tool.annotations, tool.name).toEqual(READS_ONLY);
  });

  it('list the topics phantom_read_topic accepts and topics/ holds, no more and no fewer', async () => {
    const listed = (await listing()).topics.map((entry) => entry.topic);
    const accepted = (await readTool()).inputSchema.properties?.topic?.enum ?? [];
    expect(listed).toEqual([...TOPIC_IDS]);
    expect([...accepted].sort()).toEqual([...TOPIC_IDS].sort());
    expect(topicFilesOnDisk()).toEqual([...TOPIC_IDS].sort());
  });

  it('list each topic with the title and summary its file opens with, and give its first sentence in phantom_read_topic', async () => {
    const readDescription = (await readTool()).description ?? '';
    for (const entry of (await listing()).topics) {
      const [titleLine, , summaryLine] = fileText(entry.topic as TopicId).split('\n');
      expect(titleLine).toBe(`# ${entry.title}`);
      expect(summaryLine).toBe(entry.summary);
      expect(readDescription).toContain(`${entry.topic}: ${firstSentenceOf(entry.summary)}`);
    }
  });

  it('return each topic file as it is, and the same answer when called again', async () => {
    for (const topic of TOPIC_IDS) {
      const first = answerOf(await agent.callTool('phantom_read_topic', { topic }));
      expect(first.isError, topic).toBeFalsy();
      expect(first.content).toEqual([{ type: 'text', text: fileText(topic) }]);
      expect(answerOf(await agent.callTool('phantom_read_topic', { topic }))).toEqual(first);
    }
    expect(answerOf(await agent.callTool('phantom_list_topics'))).toEqual(answerOf(await agent.callTool('phantom_list_topics')));
  });

  it('refuse a topic outside the list, then keep answering', async () => {
    const notATopic = fc.string({ maxLength: 40 }).filter((text) => !(TOPIC_IDS as readonly string[]).includes(text));
    await fc.assert(
      fc.asyncProperty(notATopic, async (topic) => {
        const reply = await agent.callTool('phantom_read_topic', { topic });
        expect(reply.error !== undefined || answerOf(reply).isError === true, JSON.stringify(reply)).toBe(true);
        expect((await listing()).topics).toHaveLength(TOPIC_IDS.length);
      }),
    );
  });
});

describe('the topics', () => {
  it('point to other topics only by ids that exist', () => {
    for (const topic of TOPIC_IDS) {
      for (const [, named] of fileText(topic).matchAll(/topic `([^`]+)`/gi)) expect(TOPIC_IDS, `topics/${topic}.md names ${named}`).toContain(named);
    }
  });
});

describe('the README', () => {
  it('lists every tool and topic in order, no more and no fewer', async () => {
    expect(firstCellsOfReadmeTableUnder('Tools')).toEqual((await agent.listTools()).map((tool) => tool.name));
    expect(firstCellsOfReadmeTableUnder('Topics')).toEqual([...TOPIC_IDS]);
  });
});
