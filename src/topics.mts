import { readFileSync } from 'node:fs';

export const TOPIC_IDS = ['overview', 'router', 'request-flow', 'cli', 'api', 'privacy'] as const;

export type TopicId = (typeof TOPIC_IDS)[number];

export type Topic = { topic: TopicId; title: string; summary: string; markdown: string };

export const TOPICS_FOLDER = new URL('../topics/', import.meta.url);

const TITLE_THEN_SUMMARY = /^# (?<title>[^\n]+)\n\n(?<summary>(?:[^\n]+\n)+)/;

export function parseTopic(topic: TopicId, markdown: string): Topic {
  const parts = TITLE_THEN_SUMMARY.exec(markdown)?.groups;
  if (!parts) throw new Error(`topics/${topic}.md must open with a "# Title" line, a blank line and a summary paragraph.`);
  return { topic, title: parts.title.trim(), summary: parts.summary.replaceAll('\n', ' ').trim(), markdown };
}

export function readTopics(): Topic[] {
  return TOPIC_IDS.map((topic) => parseTopic(topic, readFileSync(new URL(`${topic}.md`, TOPICS_FOLDER), 'utf8')));
}
