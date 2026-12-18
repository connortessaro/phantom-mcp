import { readFileSync } from 'node:fs';

export const TOPIC_IDS = ['overview', 'router', 'request-flow', 'cli', 'api', 'privacy'] as const;

export type TopicId = (typeof TOPIC_IDS)[number];

export type Topic = { title: string; summary: string; markdown: string };

export const TOPICS_FOLDER = new URL('../topics/', import.meta.url);

// A "# Title" line, a blank line and a summary line, then a blank line or the end of the file.
// Neither the title nor the summary may start or end with whitespace.
const TITLE_LINE_THEN_SUMMARY_LINE = /^# (?<title>\S(?:.*\S)?)\n\n(?<summary>\S(?:.*\S)?)(?:\n\n|\n?$)/;

export function parseTopic(topic: TopicId, markdown: string): Topic {
  const parts = TITLE_LINE_THEN_SUMMARY_LINE.exec(markdown)?.groups;
  if (!parts) throw new Error(`topics/${topic}.md must open with a "# Title" line, a blank line and a summary on one line.`);
  return { title: parts.title, summary: parts.summary, markdown };
}

export function readTopics(): Readonly<Record<TopicId, Topic>> {
  const readTopic = (topic: TopicId) => parseTopic(topic, readFileSync(new URL(`${topic}.md`, TOPICS_FOLDER), 'utf8'));
  // TOPIC_IDS lists every TopicId, so the record holds a topic for each id.
  return Object.fromEntries(TOPIC_IDS.map((topic) => [topic, readTopic(topic)])) as Record<TopicId, Topic>;
}

// The text up to and including the first period that comes before a space or ends the text.
const FIRST_SENTENCE = /^.*?\.(?= |$)/s;

// Returns an empty string when no period qualifies.
export function firstSentenceOf(text: string): string {
  return FIRST_SENTENCE.exec(text)?.[0] ?? '';
}
