import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseTopic, TOPIC_IDS } from '../src/topics.mts';

const oneLine = fc
  .string({ minLength: 1, maxLength: 60 })
  .map((text) => text.replace(/[\r\n]/g, ' ').trim())
  .filter((text) => text.length > 0);

describe('parseTopic', () => {
  it('reads back the title and summary a topic file was written with', () => {
    fc.assert(
      fc.property(fc.constantFrom(...TOPIC_IDS), oneLine, oneLine, fc.string(), (topic, title, summary, body) => {
        const markdown = `# ${title}\n\n${summary}\n\n${body}`;
        expect(parseTopic(topic, markdown)).toEqual({ topic, title, summary, markdown });
      }),
    );
  });

  it.each([
    ['an empty file', ''],
    ['no title', 'A summary.\n'],
    ['a second-level title', '## Title\n\nA summary.\n'],
    ['no blank line after the title', '# Title\nA summary.\n'],
    ['no summary', '# Title\n\n'],
  ])('refuses %s', (_case, markdown) => {
    expect(() => parseTopic('overview', markdown)).toThrow(/topics\/overview\.md must open with a "# Title" line/);
  });
});
