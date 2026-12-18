import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseTopic, TOPIC_IDS } from '../src/topics.mts';

const oneLine = fc
  .string({ minLength: 1, maxLength: 60 })
  .map((text) => text.replace(/[\r\n]/g, ' ').trim())
  .filter((text) => text.length > 0);
const afterTheSummary = fc.oneof(fc.constant(''), fc.constant('\n'), fc.string().map((body) => `\n\n${body}`));

describe('parseTopic', () => {
  it('reads back the title and summary a topic file was written with', () => {
    fc.assert(
      fc.property(fc.constantFrom(...TOPIC_IDS), oneLine, oneLine, afterTheSummary, (topic, title, summary, rest) => {
        const markdown = `# ${title}\n\n${summary}${rest}`;
        expect(parseTopic(topic, markdown)).toEqual({ title, summary, markdown });
      }),
    );
  });

  it.each([
    ['an empty file', ''],
    ['no title', 'A summary.\n'],
    ['a second-level title', '## Title\n\nA summary.\n'],
    ['no blank line after the title', '# Title\nA summary.\n'],
    ['no summary', '# Title\n\n'],
    ['a summary on two lines', '# Title\n\nA summary\non two lines.\n\nThe body.\n'],
    ['a title of only spaces', '#   \n\nA summary.\n\nThe body.\n'],
    ['a summary that ends with a space', '# Title\n\nA summary. \n\nThe body.\n'],
  ])('refuses %s', (_case, markdown) => {
    expect(() => parseTopic('overview', markdown)).toThrow(/topics\/overview\.md must open with a "# Title" line/);
  });
});
