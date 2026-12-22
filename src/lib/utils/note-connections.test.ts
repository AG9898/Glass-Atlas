import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '$lib/server/markdown';
import { findNoteConnections, type NoteConnection } from './note-connections';
import { layoutFor } from './note-panes';

const TARGETS = [
  { slug: 'loop', title: 'The Loop Is the Skill', body: '' },
  { slug: 'terminal', title: 'Terminal or App?', body: '' },
];
const titles = new Map([['source', 'Source'], ...TARGETS.map((n) => [n.slug, n.title] as const)]);

const connectionsIn = (body: string) =>
  findNoteConnections([{ slug: 'source', title: 'Source', body }, ...TARGETS]);

function only(body: string): NoteConnection {
  const found = connectionsIn(body);
  expect(found).toHaveLength(1);
  const [connection] = found;
  const { sentence, words, wordsStart } = connection;
  expect(sentence.slice(wordsStart, wordsStart + words.length)).toBe(words);
  return connection;
}

describe('findNoteConnections', () => {
  it('returns the words, sentence and section of a link', () => {
    expect(
      connectionsIn('Opening.\n\n## How I work\n\nFirst one. It runs in a [[loop|Ralph loop]]. Then more.'),
    ).toEqual([
      {
        sourceSlug: 'source',
        targetSlug: 'loop',
        words: 'Ralph loop',
        sentence: 'It runs in a Ralph loop.',
        wordsStart: 13,
        section: { id: 'section-how-i-work', title: 'How I work' },
      },
    ]);
  });

  it('uses the title when the author wrote no words', () => {
    for (const link of ['[[loop]]', '[[ loop ]]', '[[loop|]]']) {
      expect(only(`See ${link}.`).sentence).toBe('See The Loop Is the Skill.');
    }
  });

  it('has no section before the first heading', () => {
    expect(only('See [[loop]].\n\n## Later').section).toBeNull();
  });

  it('ignores drafts, missing notes, links to itself and links in code', () => {
    expect(
      connectionsIn('[[a-draft|draft]] [[missing]] [[source]] `[[loop]]`\n\n```\n[[loop]]\n```\n\n    [[loop]]'),
    ).toEqual([]);
  });

  it('keeps both sentences when two notes link both ways, as one pair on the map', () => {
    const found = findNoteConnections([
      { slug: 'a', title: 'A', body: 'A leads to [[b|the next]].' },
      { slug: 'b', title: 'B', body: 'B goes back to [[a|the first]].' },
    ]);
    expect(found.map((c) => [c.sourceSlug, c.targetSlug, c.sentence])).toEqual([
      ['a', 'b', 'A leads to the next.'],
      ['b', 'a', 'B goes back to the first.'],
    ]);
    expect(layoutFor(['a', 'b'], found)?.links).toHaveLength(1);
  });

  it('returns a repeated link once, from its first place in the note', () => {
    const { words, section } = only('## One\n\nThe [[loop|first]].\n\n## Two\n\nThe [[loop|second]].');
    expect([words, section?.title]).toEqual(['first', 'One']);
  });

  it('finds several links in one sentence', () => {
    expect(connectionsIn('Both [[loop|this]] and [[terminal|that]] help.').map((c) => c.wordsStart)).toEqual([
      5, 14,
    ]);
  });

  it('points at the right words when the sentence repeats them', () => {
    expect(only('A loop is not a [[loop|loop]].').wordsStart).toBe(16);
  });

  it.each([
    ['a list', '- One. Two.\n- Uses the [[loop|loop]] daily. Always.\n  - Nested.', 'Uses the loop daily.'],
    ['a list item with no full stop', '1. Plan\n2. Run the [[loop|loop]]\n3. Stop', 'Run the loop'],
    ['a quote', '> He said it.\n> Try the\n> [[loop|loop]] first. Then rest.', 'Try the loop first.'],
    ['a table', '| A | B |\n|---|---|\n| x | The [[loop\\|loop]] cell |', 'The loop cell'],
    ['a heading', '## About the [[loop|loop]]', 'About the loop'],
    ['a line beside a fence', '```\nCode. Here.\n```\nRun the [[loop|loop]].\n```\nMore.\n```', 'Run the loop.'],
  ])('reads the sentence in %s', (_, body, sentence) => {
    expect(only(body).sentence).toBe(sentence);
  });

  it.each([
    [
      'Markdown',
      'A **bold _[[loop|loop]]_** with [a site](https://x.dev), ~~old~~ R&amp;D\\* and `npm run dev`. Next.',
      'A bold loop with a site, old R&D* and npm run dev.',
    ],
    ['line breaks', 'One\ntwo  \nthree [[loop|the\nloop]]. Next.', 'One two three the loop.'],
    ['images and HTML', 'See ![alt](x.png) <b>the</b> [[loop|loop]]. Next.', 'See the loop.'],
    ['footnote marks', 'Start.[^1] The [[loop|loop]][^1] ends.\n\n[^1]: A note.', 'The loop ends.'],
  ])('removes %s', (_, body, sentence) => {
    expect(only(body).sentence).toBe(sentence);
  });

  it.each([
    ['file names and versions', 'Read AGENTS.md in v2.1 of the [[loop|loop]]. Done.', 'Read AGENTS.md in v2.1 of the loop.'],
    ['full stops in code', 'Set `a. B` for the [[loop|loop]]. Done.', 'Set a. B for the loop.'],
    ['full stops in the link', 'Try [[loop|Plan. Then run.]] today. Done.', 'Try Plan. Then run. today.'],
    ['a title ending in a question mark', 'I asked [[terminal]] before the move. Done.', 'I asked Terminal or App? before the move.'],
    ['a title ending the sentence', 'I wrote [[terminal]] It was fun.', 'I wrote Terminal or App?'],
    ['abbreviations', 'Use tools, e.g. Claude vs. Codex, in a [[loop|loop]]. Done.', 'Use tools, e.g. Claude vs. Codex, in a loop.'],
    ['speech marks', 'He said “Stop.” The [[loop|loop]] ran! Done.', 'The loop ran!'],
  ])('splits sentences around %s', (_, body, sentence) => {
    expect(only(body).sentence).toBe(sentence);
  });

  it('leaves a quoted heading behind when the quote ends', () => {
    expect(only('## Mine\n\n> ## Theirs\n>\n> Words.\n\nThe [[loop]].').section?.title).toBe('Mine');
  });

  it('returns section ids that land on the same heading in the rendered note', async () => {
    const headings = [
      '## Setup',
      '## Setup',
      '## Setup 2',
      '### Why `[[loop]]` & "docs/INDEX.md" isn\'t *enough*, really?! ##',
      '## After [[loop]]',
      '## After [[loop|that loop]] and [a site](https://x.dev)',
      '## After [[a-draft]]',
      'Underlined\n===',
      '## ???',
      '## 上下文',
      '```md\n## Setup\n# Not a heading\n```\n\n## Setup',
      '> ## Quoted\n>\n> Text.\n\n## Note title',
    ];

    // Each heading in turn is the one just above the link.
    for (let i = 0; i < headings.length; i++) {
      const above = headings.slice(0, i + 1).join('\n\n');
      const below = headings.slice(i + 1).join('\n\n');
      const body = `Intro.\n\n${above}\n\nMARK [[terminal]].\n\n${below}`;
      const section = connectionsIn(body).find((c) => c.targetSlug === 'terminal')?.section;

      const html = await renderMarkdown(body, titles);
      const [heading] = [...html.slice(0, html.indexOf('MARK')).matchAll(/<h\d id="([^"]*)">(.*?)<\/h\d>/g)].slice(-1);
      expect(section?.id).toBe(heading[1]);
      expect(html.split(`id="${section?.id}"`)).toHaveLength(2);
      const seen = heading[2].replace(/<[^>]+>/g, '').replace(/&#x26;/g, '&');
      expect(section?.title).toBe(seen);
    }
  });
});
