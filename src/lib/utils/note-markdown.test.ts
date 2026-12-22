import { describe, expect, it } from 'vitest';
import { readHeadings } from './note-markdown';

const titles = new Map([['the-loop', 'The Loop']]);

describe('readHeadings', () => {
  it('lists headings with the ids and words the page shows', () => {
    const { headings } = readHeadings(
      '# One\n\n## About [[the-loop]] and `code`\n\n### One\n\n##\n\n> ## Quoted\n\n```\n# code\n```',
      titles,
    );
    expect(headings).toEqual([
      { id: 'section-one', title: 'One', depth: 1 },
      { id: 'section-about-the-loop-and-code', title: 'About The Loop and code', depth: 2 },
      { id: 'section-one-2', title: 'One', depth: 3 },
    ]);
  });

  it('says whether anything comes before the first heading', () => {
    const opens = (markdown: string) => readHeadings(markdown, titles).hasOpening;
    expect(opens('Hello\n\n## One')).toBe(true);
    expect(opens('No headings')).toBe(true);
    expect(opens('## One\n\nHello')).toBe(false);
    expect(opens('')).toBe(false);
  });
});
