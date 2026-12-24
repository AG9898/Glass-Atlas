import { beforeEach, describe, expect, it, vi } from 'vitest';
import { layoutFor } from '$lib/utils/note-panes';
import { buildExtras, describeFound, holdBackBlock, labelEvidence, readBlock } from './chat-components';
import type { PublishedNoteText } from './db/notes';
import { chunkBodyBySectionAndParagraph } from './embeddings';
import { renderMarkdown } from './markdown';

const warn = vi.spyOn(console, 'warn');
beforeEach(() => void warn.mockReset());

const dates: Record<string, string> = { loop: '2026-06-22', docs: '2026-06-08', start: '2026-05-04' };

function note(slug: string, body: string, more: Partial<PublishedNoteText> = {}): PublishedNoteText {
  const publishedAt = dates[slug] ? new Date(dates[slug]) : null;
  return { slug, title: `Title of ${slug}`, body, takeaway: null, category: 'process', publishedAt, ...more };
}

let nextId = 0;
/** Every chunk of a note as the search would return it. */
function chunksOf({ slug, title, body }: PublishedNoteText) {
  return chunkBodyBySectionAndParagraph(body).map((chunk) => ({
    ...chunk,
    id: (nextId += 1),
    noteSlug: slug,
    noteTitle: title,
    distance: 0.1,
  }));
}

const label = (evidence: PublishedNoteText[], published = evidence) =>
  labelEvidence(
    evidence.map((entry) => ({ slug: entry.slug, chunks: chunksOf(entry) })),
    published,
  );

/** The passages of a single note with this body. */
const passagesIn = (body: string, others: PublishedNoteText[] = []) => {
  const source = note('source', body);
  return [...labelEvidence([{ slug: 'source', chunks: chunksOf(source) }], [source, ...others]).passages.values()];
};
const quotesIn = (body: string) => passagesIn(body).map(({ quote }) => quote.text);
const listsIn = (body: string) => [...label([note('source', body)]).lists.values()];

// ---------------------------------------------------------------------------

describe('labelEvidence', () => {
  it('numbers passages and lists across notes, in the order of the prompt', () => {
    const loop = note('loop', 'One.\n\n1. A\n2. B');
    const docs = note('docs', 'Two.\n\n- not numbered\n\n1. C\n2. D');
    const chunks = [...chunksOf(loop), ...chunksOf(docs)];
    const evidence = labelEvidence(
      [loop, docs].map(({ slug }) => ({ slug, chunks: chunks.filter((c) => c.noteSlug === slug) })),
      [docs, loop],
    );

    expect([...evidence.notes.keys()]).toEqual(['loop', 'docs']);
    expect([...evidence.passages].map(([id, p]) => [id, p.note.slug, p.quote.text])).toEqual([
      ['P1', 'loop', 'One.'],
      ['P2', 'docs', 'Two.'],
    ]);
    expect([...evidence.lists].map(([id, l]) => [id, l.note.slug])).toEqual([
      ['L1', 'loop'],
      ['L2', 'docs'],
    ]);
    // The lists' own chunks can't be quoted, so they have no id.
    expect(chunks.map(({ id }) => evidence.passageIds.get(id))).toEqual([
      'P1',
      undefined,
      'P2',
      undefined,
      undefined,
    ]);
  });

  it('takes titles, dates and reading time from the note, and keeps a missing date missing', () => {
    const undated = note('undated', 'word '.repeat(700), { title: 'Never dated', category: null });
    const { notes } = label([note('loop', 'One.'), undated]);
    expect(notes.get('loop')).toEqual({
      slug: 'loop',
      title: 'Title of loop',
      category: 'process',
      publishedAt: '2026-06-22T00:00:00.000Z',
      minutes: 1,
    });
    expect(notes.get('undated')).toMatchObject({ publishedAt: null, category: null, minutes: 3 });
  });

  it('leaves out a note that is not published', () => {
    const draft = note('a-draft', 'Secret.\n\n1. A\n2. B');
    const { notes, passages, lists } = label([draft], [note('loop', 'One.')]);
    expect([notes.size, passages.size, lists.size]).toEqual([0, 0, 0]);
  });

  it('never shows the slug of a draft that a note links to without words', () => {
    const body =
      'See [[a-draft]].\n\nSee [[a-draft|my plan]].\n\nSee [[loop]].\n\n1. Read [[a-draft]]\n2. Stop\n\nFrom [[a-draft]]:\n\n1. A\n2. B';
    const [first, ...rest] = passagesIn(body, [note('loop', '')]);
    expect([first, ...rest].map(({ quote }) => quote.text)).toEqual([
      'See my plan.',
      'See Title of loop.',
    ]);
    expect(first.before).toEqual([]);
    expect(listsIn(body).map(({ parts }) => parts)).toEqual([[{ intro: null, steps: ['A', 'B'] }]]);
  });

  it('gives no id to a passage that has changed since it was indexed', () => {
    const before = note('source', 'Old words.\n\nSame words.');
    const after = note('source', 'New words.\n\nSame words.');
    const { passages } = labelEvidence([{ slug: 'source', chunks: chunksOf(before) }], [after]);
    expect([...passages.values()].map(({ quote }) => quote.text)).toEqual(['Same words.']);
  });
});

describe('quotes', () => {
  const sentence = (length: number) => `X${'x'.repeat(length - 2)}.`;

  it('are cut after the last whole sentence within 320 characters', () => {
    const full = `${sentence(200)} ${sentence(119)}`;
    expect(full).toHaveLength(320);
    expect(quotesIn(full)).toEqual([full]);
    expect(quotesIn(`${sentence(200)} ${sentence(120)}`)).toEqual([sentence(200)]);
    expect(quotesIn(`${full} More.`)).toEqual([full]);
    expect(quotesIn(sentence(320))).toEqual([sentence(320)]);
    expect(quotesIn(sentence(321))).toEqual([]);
  });

  it.each([
    ['formatting', 'A **bold** _claim_ with `code. Here` and [a site](https://x.dev).', 'A bold claim with code. Here and a site.'],
    ['line breaks', '> Enough to act.  \n> Not enough\n> to wander.', 'Enough to act. Not enough to wander.'],
    ['no full stop', '> Make it part of a loop', 'Make it part of a loop'],
    ['a lead-in at the end', 'It is simple. It goes like this:', 'It is simple.'],
    ['a quote straight after a paragraph', 'All valid. I ask:\n> **How?**', 'All valid.'],
    ['an abbreviation at the limit', `Use tools, e.g. ${'x'.repeat(320)}.`, undefined],
    ['speech marks', `He said “Stop.” ${sentence(320)}`, 'He said “Stop.”'],
    ['Windows line endings', 'One\r\ntwo.\r\n\r\n```\r\ncode\r\n```\r\n', 'One two.'],
  ])('handle %s', (_, body, expected) => {
    expect(quotesIn(body)).toEqual(expected === undefined ? [] : [expected]);
  });

  it.each([
    ['a lead-in', 'They have:'],
    ['a list', '- One.\n- Two.'],
    ['a table', '| A | B |\n|---|---|\n| One. | Two. |'],
    ['code', '```md\nOne.\n\nTwo.\n```'],
    ['a picture', '{{media src="https://x.dev/a.png" type="image" caption="A caption."}}'],
    ['raw HTML', '<div onclick="x()">One.</div>'],
  ])('are never made from %s', (_, body) => {
    expect(quotesIn(body)).toEqual([]);
  });

  it('link to the section that holds them, which is where they are on the page', async () => {
    const body = [
      'Opening.',
      '## Setup',
      'Same words.',
      '```md\n# Not a heading\n\nNot a quote.\n```',
      'After the code.',
      '## Setup',
      'Same words.',
      'Underlined\n===',
      'Last words.',
    ].join('\n\n');
    const found = passagesIn(body);
    expect(found.map(({ quote }) => [quote.text, quote.section?.id ?? null])).toEqual([
      ['Opening.', null],
      ['Same words.', 'section-setup'],
      ['After the code.', 'section-setup'],
      ['Same words.', 'section-setup-2'],
      ['Last words.', 'section-underlined'],
    ]);

    const html = await renderMarkdown(body, new Map());
    for (const { quote } of found.slice(1)) {
      const section = html.split(/(?=<h\d )/).find((part) => part.includes(`id="${quote.section?.id}"`));
      expect(section).toContain(quote.text);
    }
  });

  it('link to the top of a note whose first heading repeats its title, because that heading is hidden', () => {
    const [first, second] = passagesIn('# Title of source\n\nOne.\n\n## Title of source\n\nTwo.');
    expect(first.quote.section).toBeNull();
    expect(second.quote.section?.id).toBe('section-title-of-source-2');
  });

  it('come with the text on either side, from the same section and with nothing left out between', () => {
    const long = sentence(200);
    const found = passagesIn(
      `## A\n\nFirst.\n\n${long} ${long}\n\nThird.\n\n- list\n\nFourth.\n\n## B\n\nFifth.`,
    );
    const around = found.map(({ before, after }) => [before, after]);
    expect(around).toEqual([
      [[], [`${long} ${long}`]],
      [['First.'], [long, 'Third.']],
      [[`${long} ${long}`], []],
      [[], []],
      [[], []],
    ]);
  });
});

describe('numbered lists', () => {
  it('are the items in the author’s words, with their section and the line above', () => {
    expect(
      listsIn('## Repair\n\nSee this. It goes:\n\n1. Open the `.fmw` **file**.\n2. Stop\n   - a detail'),
    ).toEqual([
      expect.objectContaining({
        section: { id: 'section-repair', title: 'Repair' },
        parts: [{ intro: 'It goes:', steps: ['Open the .fmw file.', 'Stop'] }],
      }),
    ]);
  });

  it('carry on when the author breaks off and continues the numbers', () => {
    const parts = listsIn('Now:\n\n1. A\n2. B\n\nLater:\n\n3. C\n\nA pause.\n\n4. D')[0].parts;
    expect(parts).toEqual([
      { intro: 'Now:', steps: ['A', 'B'] },
      { intro: 'Later:', steps: ['C'] },
      { intro: null, steps: ['D'] },
    ]);
  });

  it.each([
    ['bullets', '- A\n- B'],
    ['a single item', '1. A'],
    ['a list that starts in the middle', '3. C\n4. D'],
    ['an empty item', '1. A\n2.\n3. C'],
    ['an item that is only code', '1. A\n2. ```\n   code\n   ```'],
    ['a sentence too long to show', `1. A\n2. ${'x'.repeat(321)}`],
    ['more than twenty steps', Array.from({ length: 21 }, (_, i) => `${i + 1}. Step`).join('\n')],
    ['a list inside code', '```\n1. A\n2. B\n```'],
  ])('leave out %s', (_, body) => {
    expect(listsIn(body)).toEqual([]);
  });

  it('do not skip numbers', () => {
    const lists = listsIn('1. A\n2. B\n\nText.\n\n4. D\n5. E');
    expect(lists.map(({ parts }) => parts)).toEqual([[{ intro: null, steps: ['A', 'B'] }]]);
  });

  it('do not continue into another section', () => {
    const lists = listsIn('1. A\n2. B\n\n## Next\n\n3. C\n4. D');
    expect(lists.map(({ parts }) => parts)).toEqual([[{ intro: null, steps: ['A', 'B'] }]]);
  });

  it('stop at five for one prompt', () => {
    expect(listsIn(Array(8).fill('Text.\n\n1. A\n2. B').join('\n\n'))).toHaveLength(5);
  });
});

// ---------------------------------------------------------------------------

const PUBLISHED = [
  note('loop', 'Loop first. It builds on [[docs|the docs]].\n\nLoop second.\n\n1. Plan\n2. Run', { category: 'tooling' }),
  note('docs', '## Why\n\nDocs first.\n\nDocs second.', { takeaway: 'Docs takeaway.' }),
  note('start', 'Start here. See [[loop]].', { takeaway: 'Start takeaway.' }),
  note('undated', 'No date. See [[hidden]] or [[docs]].', { takeaway: 'Undated takeaway.' }),
  note('elsewhere', 'Published, but not in the prompt. See [[loop]].'),
  ...['e', 'f', 'g', 'h'].map((slug) => note(slug, 'More.', { publishedAt: new Date('2026-07-01') })),
];
const IN_PROMPT = PUBLISHED.filter(({ slug }) => slug !== 'elsewhere');
const EVIDENCE = labelEvidence(
  IN_PROMPT.map((entry) => ({
    slug: entry.slug,
    chunks: ['loop', 'docs'].includes(entry.slug) ? chunksOf(entry) : [],
  })),
  PUBLISHED,
);
// P1, P2: loop. P3, P4: docs. L1: loop.

const block = (content: unknown) => `<<<atlas\n${JSON.stringify(content)}\natlas>>>`;
const read = (component: unknown) => readBlock(block({ used: ['loop'], component }), EVIDENCE);
const reasons = () => warn.mock.calls.map((call) => call[1]);

function expectDropped(component: unknown, reason: string) {
  warn.mockClear();
  expect(read(component)).toEqual({ used: ['loop'], component: null });
  expect(reasons()).toEqual([reason]);
}

describe('readBlock', () => {
  const summary = (slug: string) => expect.objectContaining({ slug, title: `Title of ${slug}` });

  it('builds a comparison, with the quotes in the order of the notes', () => {
    const { component } = read({
      use: 'compare',
      notes: ['loop', 'docs'],
      points: [
        { about: ' What it saves ', passages: ['P3', 'P1'] },
        { about: 'What it costs', passages: ['P2', 'P4'] },
      ],
    });
    const why = { id: 'section-why', title: 'Why' };
    expect(component).toEqual({
      use: 'compare',
      notes: [summary('loop'), summary('docs')],
      points: [
        {
          about: 'What it saves',
          quotes: [
            { text: 'Loop first. It builds on the docs.', section: null },
            { text: 'Docs first.', section: why },
          ],
        },
        {
          about: 'What it costs',
          quotes: [
            { text: 'Loop second.', section: null },
            { text: 'Docs second.', section: why },
          ],
        },
      ],
    });
  });

  it('builds a reading path, with the words that link each note to the last', () => {
    const { component } = read({
      use: 'path',
      notes: [
        { note: 'start', why: 'It begins here.' },
        { note: 'loop', why: 'Then the "loop", isn’t it — 1:1?' },
        { note: 'docs', why: 'Then docs.' },
        { note: 'e', why: 'Then more.' },
      ],
    });
    expect(component).toEqual({
      use: 'path',
      stops: [
        { note: summary('start'), why: 'It begins here.', linkWords: null },
        { note: summary('loop'), why: 'Then the "loop", isn’t it — 1:1?', linkWords: 'Title of loop' },
        { note: summary('docs'), why: 'Then docs.', linkWords: 'the docs' },
        { note: summary('e'), why: 'Then more.', linkWords: null },
      ],
    });
  });

  it('builds a timeline in date order, with undated notes marked and last', () => {
    const { component } = read({ use: 'timeline', notes: ['undated', 'loop', 'e', 'start', 'docs'] });
    if (component?.use !== 'timeline') throw new Error('no timeline');
    expect(component.stops.map(({ note, quote }) => [note.slug, note.publishedAt, quote?.text])).toEqual([
      ['start', '2026-05-04T00:00:00.000Z', 'Start takeaway.'],
      ['docs', '2026-06-08T00:00:00.000Z', 'Docs first.'],
      ['loop', '2026-06-22T00:00:00.000Z', 'Loop first. It builds on the docs.'],
      ['e', '2026-07-01T00:00:00.000Z', undefined],
      ['undated', null, 'Undated takeaway.'],
    ]);
  });

  it('builds a passage and steps', () => {
    expect(read({ use: 'passage', passage: 'P3' }).component).toEqual({
      use: 'passage',
      note: summary('docs'),
      quote: { text: 'Docs first.', section: { id: 'section-why', title: 'Why' } },
      before: [],
      after: ['Docs second.'],
    });
    expect(read({ use: 'steps', list: 'L1' }).component).toEqual({
      use: 'steps',
      note: summary('loop'),
      section: null,
      parts: [{ intro: null, steps: ['Plan', 'Run'] }],
    });
  });

  it('builds a map from the links among its own notes, ready for the prepared layouts', () => {
    const slugs = ['docs', 'loop', 'start'];
    const { component } = read({ use: 'map', notes: slugs });
    if (component?.use !== 'map') throw new Error('no map');
    expect(component.notes).toEqual(slugs.map(summary));
    expect(component.connections.map((c) => [c.sourceSlug, c.targetSlug, c.words])).toEqual([
      ['loop', 'docs', 'the docs'],
      ['start', 'loop', 'Title of loop'],
    ]);
    expect(layoutFor(slugs, component.connections)?.links).toHaveLength(2);
  });

  it('leaves out a link whose sentence shows the slug of a draft', () => {
    const { component } = read({ use: 'map', notes: ['undated', 'docs'] });
    expect(component).toEqual(expect.objectContaining({ use: 'map', connections: [] }));
    expect(JSON.stringify(component)).not.toContain('hidden');
  });

  it('survives JSON unchanged, so it can be sent and saved', () => {
    const { component } = read({ use: 'timeline', notes: ['undated', 'loop', 'docs'] });
    expect(JSON.parse(JSON.stringify(component))).toEqual(component);
  });

  it('accepts a block with no component, silently', () => {
    expect(readBlock(block({ used: ['docs', 'loop'] }), EVIDENCE)).toEqual({ used: ['docs', 'loop'], component: null });
    expect(read(null).component).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  const point = { about: 'Cost', passages: ['P1', 'P3'] };
  const compare = (...points: unknown[]) => ({ use: 'compare', notes: ['loop', 'docs'], points });
  const path = (...slugs: string[]) => ({ use: 'path', notes: slugs.map((slug) => ({ note: slug, why: 'So.' })) });

  it.each<[string, unknown, string]>([
    ['a note that is not in the prompt', { use: 'map', notes: ['loop', 'elsewhere'] }, 'unknown note'],
    ['a note that does not exist', path('loop', 'hidden'), 'unknown note'],
    ['a slug with a path in it', { use: 'map', notes: ['loop', '../admin'] }, 'unknown note'],
    ['a passage that was not offered', { use: 'passage', passage: 'P9' }, 'unknown passage'],
    ['a list where a passage belongs', { use: 'passage', passage: 'L1' }, 'unknown passage'],
    ['a passage in lower case', { use: 'passage', passage: 'p1' }, 'unknown passage'],
    ['an id that is not text', { use: 'passage', passage: ['P1'] }, 'unknown passage'],
    ['an inherited name as an id', { use: 'passage', passage: '__proto__' }, 'unknown passage'],
    ['a list that was not offered', { use: 'steps', list: 'L2' }, 'unknown list'],
    ['a missing id', { use: 'steps' }, 'unknown list'],

    ['one note to compare', { ...compare(point), notes: ['loop'] }, 'wrong number of notes'],
    ['three notes to compare', { ...compare(point), notes: ['loop', 'docs', 'e'] }, 'wrong number of notes'],
    ['no points', compare(), 'wrong number of points'],
    ['four points', compare(point, point, point, point), 'wrong number of points'],
    ['one passage', compare({ about: 'Cost', passages: ['P1'] }), 'wrong number of passages'],
    ['two passages from one note', compare({ about: 'Cost', passages: ['P1', 'P2'] }), 'not one passage from each note'],
    ['one note in a path', path('loop'), 'wrong number of notes'],
    ['five notes in a path', path('loop', 'docs', 'e', 'f', 'g'), 'wrong number of notes'],
    ['two notes in a timeline', { use: 'timeline', notes: ['loop', 'docs'] }, 'wrong number of notes'],
    ['eight notes in a timeline', { use: 'timeline', notes: IN_PROMPT.map(({ slug }) => slug) }, 'wrong number of notes'],
    ['one note on a map', { use: 'map', notes: ['loop'] }, 'wrong number of notes'],
    ['six notes on a map', { use: 'map', notes: ['loop', 'docs', 'e', 'f', 'g', 'h'] }, 'wrong number of notes'],
    ['notes that are not a list', { use: 'map', notes: { length: 2, 0: 'loop', 1: 'docs' } }, 'wrong number of notes'],

    ['a repeated note on a map', { use: 'map', notes: ['loop', 'loop'] }, 'something is repeated'],
    ['a repeated note in a path', path('loop', 'loop'), 'something is repeated'],
    ['a repeated point', compare(point, { ...point, about: 'cost' }), 'something is repeated'],

    ['an unknown component', { use: 'video', passage: 'P1' }, 'unknown component'],
    ['an inherited name as a component', { use: 'constructor' }, 'unknown component'],
    ['a component that is text', '<b>hi</b>', 'unknown component'],
    ['a list of components', [{ use: 'passage', passage: 'P1' }], 'unknown component'],
    ['an extra quote', { use: 'passage', passage: 'P1', quote: 'I never said this.' }, 'unknown field'],
    ['an extra link', { use: 'path', notes: [{ note: 'loop', why: 'So.', href: 'https://evil.example' }, { note: 'docs', why: 'So.' }] }, 'unknown field'],
    ['an extra title on a point', compare({ ...point, onclick: 'x()' }), 'unknown field'],
    ['a point that is not an object', compare('P1'), 'not an object'],
  ])('drops a component with %s', (_, component, reason) => {
    expectDropped(component, reason);
  });

  it('drops a timeline with fewer than two dates', () => {
    const undated = ['a', 'b', 'c'].map((slug) => note(slug, 'Text.'));
    const evidence = labelEvidence(undated.map(({ slug }) => ({ slug, chunks: [] })), undated);
    const { component } = readBlock(block({ used: ['a'], component: { use: 'timeline', notes: ['a', 'b', 'c'] } }), evidence);
    expect(component).toBeNull();
    expect(reasons()).toEqual(['fewer than two dated notes']);
  });

  const withWhy = (why: unknown) => ({
    use: 'path',
    notes: [{ note: 'loop', why }, { note: 'docs', why: 'So.' }],
  });

  it('holds the model’s own words to their limits', () => {
    expect(read(compare({ ...point, about: 'x'.repeat(40) })).component).not.toBeNull();
    expectDropped(compare({ ...point, about: 'x'.repeat(41) }), 'text too long');
    expect(read(withWhy('x'.repeat(140))).component).not.toBeNull();
    expectDropped(withWhy('x'.repeat(141)), 'text too long');
    for (const missing of ['', '  ', null, undefined, 7, { toString: 'x' }]) {
      expectDropped(withWhy(missing), 'missing text');
    }
  });

  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '" onmouseover="x()" data-a="<',
    'Read [this](https://evil.example)',
    'See [[a-draft]]',
    'https://evil.example',
    'www.evil.example',
    '**Bold**',
    '`code`',
    '{@html x}',
    '&lt;script&gt;',
    'One\nTwo',
    'Turned \u202Eround',
    'Zero\u200Bwidth',
    'Half an emoji \uD83D',
  ])('accepts plain text only, not %j', (text) => {
    expectDropped(withWhy(text), 'text is not plain');
    expectDropped(compare({ ...point, about: text }), 'text is not plain');
  });

  it.each<[string, string, string]>([
    ['is not closed', '<<<atlas\n{"used":["loop"]}', 'not closed, or text after it'],
    ['is only a marker', '<<<atlas', 'not closed, or text after it'],
    ['has text after it', `${block({ used: ['loop'] })} Hope that helps!`, 'not closed, or text after it'],
    ['is repeated', `${block({ used: ['loop'] })}\n${block({ used: ['loop'] })}`, 'more than one block'],
    ['is empty', '<<<atlas\natlas>>>', 'not JSON'],
    ['is not JSON', '<<<atlas\n{used: SECRET}\natlas>>>', 'not JSON'],
    ['is not an object', block(['loop']), 'not an object'],
    ['is null', block(null), 'not an object'],
    ['has an unknown field', block({ used: ['loop'], html: '<b>SECRET</b>' }), 'unknown field'],
    ['has a __proto__ field', '<<<atlas {"used":["loop"],"__proto__":{"x":1}} atlas>>>', 'unknown field'],
    ['is too long', block({ used: ['loop'], component: null }).replace('\n', ' '.repeat(4000)), 'too long'],
  ])('drops everything when the block %s', (_, content, reason) => {
    expect(readBlock(content, EVIDENCE)).toEqual({ used: null, component: null });
    expect(reasons()).toEqual([reason]);
  });

  it('reads a block without its last bracket, and still checks what it says', () => {
    const read = (content: string) => readBlock(`<<<atlas\n${content}\natlas>>>`, EVIDENCE);
    expect(read('{"used":["loop"],"component":null')).toEqual({ used: ['loop'], component: null });
    expect(read('{"used":["loop"],"component":{"use":"passage","passage":"P99"}').component).toBeNull();
    expect(read('{"used":["loop"')).toEqual({ used: null, component: null });
  });

  it.each<[string, unknown]>([
    ['missing', undefined],
    ['empty', []],
    ['not a list', 'loop'],
    ['unknown', ['loop', 'elsewhere']],
    ['repeated', ['loop', 'loop']],
  ])('keeps the component when `used` is %s', (_, used) => {
    const result = readBlock(block({ used, component: { use: 'passage', passage: 'P1' } }), EVIDENCE);
    expect(result.used).toBeNull();
    expect(result.component?.use).toBe('passage');
  });

  it('never logs anything the model wrote', () => {
    for (const component of [
      { use: 'SECRET' },
      { use: 'passage', passage: 'SECRET' },
      { use: 'passage', passage: 'P1', SECRET: 1 },
      withWhy('<SECRET>'),
    ]) {
      read(component);
    }
    readBlock('<<<atlas SECRET atlas>>>', EVIDENCE);
    expect(warn).toHaveBeenCalledTimes(5);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('SECRET');
  });
});

// ---------------------------------------------------------------------------

const encoder = new TextEncoder();
const token = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content }, index: 0 }] })}\n\n`;
const DONE = 'data: [DONE]\n\n';
const tick = () => new Promise((resolve) => setTimeout(resolve));

function streamOf(chunks: Uint8Array[], failure?: Error): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i < chunks.length) controller.enqueue(chunks[i++]);
      else if (failure) controller.error(failure);
      else controller.close();
    },
  });
}

/** What a visitor receives, and what was held back. */
async function run(chunks: Uint8Array[], failure?: Error) {
  const blocks: string[] = [];
  const reader = holdBackBlock(streamOf(chunks, failure), (content) => blocks.push(content)).getReader();
  const decoder = new TextDecoder();
  let sent = '';
  let error: unknown;
  try {
    for (let read = await reader.read(); !read.done; read = await reader.read()) sent += decoder.decode(read.value);
  } catch (err) {
    error = err;
  }
  const events = sent.split('\n\n').filter(Boolean);
  const text = events
    .filter((event) => event !== 'data: [DONE]')
    .map((event) => JSON.parse(event.slice(6)).choices[0].delta.content as string)
    .join('');
  return { sent, text, blocks, error, isClosed: events[events.length - 1] === 'data: [DONE]' };
}

const runTokens = (...tokens: string[]) => run([...tokens.map(token), DONE].map((event) => encoder.encode(event)));

describe('holdBackBlock', () => {
  const ANSWER = 'Größer < better, 上下文 👩‍🚀 <<ok.';
  const BLOCK = block({ used: ['loop'], component: { use: 'path', notes: [{ note: 'loop', why: 'Für 你 🚀' }] } });

  it('gives the same result wherever the bytes are split', async () => {
    // Written without JSON escapes, so the split points include the middle of every character.
    const bytes = encoder.encode([ANSWER, '\n\n', BLOCK].map(token).join('') + DONE);
    for (let i = 0; i <= bytes.length; i++) {
      const { sent, text, blocks, isClosed } = await run([bytes.slice(0, i), bytes.slice(i)]);
      expect(text).toBe(ANSWER);
      expect(blocks).toEqual([BLOCK]);
      expect(isClosed).toBe(true);
      expect(sent).not.toContain('atlas');
    }
    const oneByOne = await run([...bytes].map((byte) => Uint8Array.of(byte)));
    expect([oneByOne.text, oneByOne.blocks]).toEqual([ANSWER, [BLOCK]]);
  });

  it('gives the same result wherever the text is split into tokens', async () => {
    const all = `${ANSWER}\n\n${BLOCK}`;
    for (let i = 0; i <= all.length; i++) {
      for (const j of [i, i + 1, i + 3, all.length]) {
        const { sent, text, blocks } = await runTokens(all.slice(0, i), all.slice(i, j), all.slice(j));
        expect(text).toBe(ANSWER);
        expect(blocks).toEqual([BLOCK]);
        expect(sent).not.toContain('atlas');
      }
    }
    // One UTF-16 unit per token, which halves the emoji.
    const { text, blocks } = await runTokens(...all.split(''));
    expect([text, blocks]).toEqual([ANSWER, [BLOCK]]);
  });

  it('sends text as it arrives, without waiting for the end', async () => {
    let upstream!: ReadableStreamDefaultController<Uint8Array>;
    const reader = holdBackBlock(new ReadableStream({ start: (c) => void (upstream = c) }), () => {}).getReader();
    for (const [arrives, goesOut] of [
      ['One', 'One'],
      [' two <', ' two'],
      ['three', ' <three'],
    ]) {
      upstream.enqueue(encoder.encode(token(arrives)));
      const { value } = await reader.read();
      expect(new TextDecoder().decode(value)).toContain(`"content":${JSON.stringify(goesOut)}`);
    }
  });

  it.each([
    'a < b and b > c',
    'cat <<EOF',
    'x <<< y',
    'x <<<atla5',
    '<< <atlas',
    'atlas>>>',
    'the atlas',
    '<<<<at',
    'It is 5 <',
    'It is 5 <<',
  ])('sends text that only looks like the marker: %j', async (text) => {
    for (let i = 0; i <= text.length; i++) {
      // Followed by more text, or the end of the answer
      const more = await runTokens(text.slice(0, i), `${text.slice(i)}.`);
      expect([more.text, more.blocks]).toEqual([`${text}.`, []]);
      if (/<<<[at]*$/.test(text)) continue;
      const last = await runTokens(text.slice(0, i), text.slice(i));
      expect([last.text, last.blocks]).toEqual([text, []]);
    }
  });

  it('drops a marker that was cut off', async () => {
    for (const cut of ['<<<', '<<<a', '<<<at', '<<<atl', '<<<atla']) {
      const { text, blocks, isClosed } = await runTokens('Answer.\n', cut);
      expect([text, blocks, isClosed]).toEqual(['Answer.', [], true]);
    }
  });

  it('holds back a block that never finishes, and drops its component', async () => {
    const all = `Answer.\n${BLOCK}`;
    for (let i = all.indexOf('<<<atlas') + 8; i < all.length; i++) {
      const { text, blocks } = await runTokens(all.slice(0, i));
      expect(text).toBe('Answer.');
      expect(blocks).toHaveLength(1);
      expect(readBlock(blocks[0], EVIDENCE)).toEqual({ used: null, component: null });
    }
  });

  it('holds back everything after the first marker, in any letter case', async () => {
    const { text, blocks } = await runTokens('Answer.', ' <<<ATLAS {} Atlas>>> more', ' <<<atlas again');
    expect(text).toBe('Answer.');
    expect(blocks).toEqual(['<<<ATLAS {} Atlas>>> more <<<atlas again']);
  });

  it('keeps no more of an endless block than it takes to reject it', async () => {
    const { text, blocks } = await runTokens('Answer.', '<<<atlas', ...Array(50).fill('x'.repeat(1000)));
    expect(text).toBe('Answer.');
    expect(blocks[0]).toHaveLength(4001);
    expect(readBlock(blocks[0], EVIDENCE).component).toBeNull();
    expect(reasons()).toEqual(['too long']);
  });

  it('closes an answer that ends without [DONE], or in the middle of an event', async () => {
    const early = await run([encoder.encode(token('Answer. ') + token('<<<atlas {') + 'data: {"choi')]);
    expect(early).toMatchObject({ text: 'Answer.', blocks: ['<<<atlas {'], isClosed: true });
    const empty = await run([]);
    expect(empty).toMatchObject({ text: '', blocks: [], isClosed: true });
  });

  it('passes a failure on, and never reports a block for it', async () => {
    const failure = new Error('upstream failed');
    const events = [token('Answer.'), token(BLOCK)].map((event) => encoder.encode(event));
    const { text, blocks, error, isClosed } = await run(events, failure);
    expect([text, blocks, error, isClosed]).toEqual(['Answer.', [], failure, false]);
  });

  it('stops the model when the visitor stops, and never reports a block', async () => {
    const cancel = vi.fn();
    const onBlock = vi.fn();
    const upstream = new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(encoder.encode(token(BLOCK))),
      cancel,
    });
    const reader = holdBackBlock(upstream, onBlock).getReader();
    const waiting = reader.read();
    await tick(); // the block has been read, and more is being waited for
    await reader.cancel('stopped');
    expect((await waiting).done).toBe(true);
    await tick();
    expect(cancel).toHaveBeenCalledWith('stopped');
    expect(onBlock).not.toHaveBeenCalled();
  });

  it('reads no further ahead than it has to', async () => {
    let left = 50;
    const upstream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(encoder.encode(token('Word. ')));
        if ((left -= 1) === 0) controller.close();
      },
    });
    const reader = holdBackBlock(upstream, () => {}).getReader();
    await tick();
    expect(left).toBeGreaterThan(40);
    await reader.cancel();
  });

  it('sends nothing but text, whatever else is in the stream', async () => {
    const odd = [
      ': comment\n\n',
      'event: x\n\n',
      'data: not json <<<atlas\n\n',
      'data: null\n\n',
      'data: {"error":"SECRET"}\n\n',
      'data: {"choices":[{"delta":{"content":7,"reasoning":"SECRET"}}]}\n\n',
      token('Answer.').replace(/\n/g, '\r\n'),
      DONE,
    ];
    const { sent, text } = await run(odd.map((event) => encoder.encode(event)));
    expect(text).toBe('Answer.');
    expect(sent).not.toMatch(/SECRET|atlas/);
  });
});

// ---------------------------------------------------------------------------

describe('buildExtras', () => {
  const start = note('start', 'Alone.', { title: 'The Start' });
  const docs = note('docs', 'See [[start|the start]] and [[loop]].', { title: 'Docs?' });
  const loop = note('loop', 'See [[docs]] and [[start]]. Not [[a-draft]].', { title: 'The Loop' });
  const evidence = label([start, docs, loop]);
  const slugsOf = (used: { slug: string }[]) => used.map(({ slug }) => slug);
  const block = (used: string[]) => `<<<atlas\n${JSON.stringify({ used, component: null })}\natlas>>>`;

  it('gives the used notes in the order of the prompt, and the found ones when none are named', () => {
    expect(slugsOf(buildExtras(block(['loop', 'start']), evidence, ['docs'], []).used)).toEqual(['start', 'loop']);
    expect(slugsOf(buildExtras(null, evidence, ['docs'], []).used)).toEqual(['docs']);
    expect(slugsOf(buildExtras(block(['a-draft']), evidence, ['loop', 'docs'], []).used)).toEqual(['docs', 'loop']);
  });

  it('fills in the component that was picked', () => {
    const picked = '<<<atlas {"used":["start"],"component":{"use":"passage","passage":"P1"}} atlas>>>';
    expect(buildExtras(picked, evidence, [], []).component).toMatchObject({ use: 'passage', quote: { text: 'Alone.' } });
  });

  it('suggests at most two questions, one for each pair of used notes that link', () => {
    const suggest = (used: string[], ...asked: string[]) =>
      buildExtras(block(used), evidence, [], asked).suggestions;
    const docsStart = 'How does "Docs?" connect to "The Start"?';
    const docsLoop = 'How does "Docs?" connect to "The Loop"?';
    const loopStart = 'How does "The Loop" connect to "The Start"?';

    expect(suggest(['start', 'docs', 'loop'])).toEqual([docsStart, docsLoop]);
    expect(suggest(['loop', 'docs'])).toEqual([docsLoop]); // they link both ways
    expect(suggest(['start'])).toEqual([]);
    expect(suggest(['start', 'docs', 'loop'], 'Hello', docsLoop)).toEqual([docsStart, loopStart]);
    expect(suggest(['start', 'docs'], 'is the start better than docs?')).toEqual([]);
  });

  it('suggests nothing about notes that a comparison or a map already shows together', () => {
    const suggestions = (component: string) =>
      buildExtras(`<<<atlas {"used":["start","docs","loop"],"component":${component}} atlas>>>`, evidence, [], [])
        .suggestions;

    expect(suggestions('{"use":"map","notes":["start","docs","loop"]}')).toEqual([]);
    expect(
      suggestions('{"use":"compare","notes":["start","docs"],"points":[{"about":"A","passages":["P1","P2"]}]}'),
    ).toEqual(['How does "Docs?" connect to "The Loop"?', 'How does "The Loop" connect to "The Start"?']);
    expect(suggestions('{"use":"path","notes":[{"note":"docs","why":"A"},{"note":"loop","why":"B"}]}')).toHaveLength(2);
  });
});

describe('the section of a found or used note', () => {
  const docs = note('docs', '## One\n\nFirst.\n\n## Two\n\nSecond.', { takeaway: 'About docs.' });
  const loop = note('loop', 'Third.\n\n## Four\n\n1. A\n2. B', { takeaway: 'About loops.' });
  const evidence = label([docs, loop]);
  const sections = (component: string) =>
    buildExtras(`<<<atlas {"used":["docs","loop"],"component":${component}} atlas>>>`, evidence, [], []).used.map(
      ({ section }) => section?.title ?? null,
    );

  it('comes with the best passage, or the takeaway for a note found without one', () => {
    expect(describeFound(evidence, ['loop', 'docs'])).toEqual([
      { ...evidence.notes.get('docs'), quote: { text: 'First.', section: { id: 'section-one', title: 'One' } } },
      { ...evidence.notes.get('loop'), quote: { text: 'Third.', section: null } },
    ]);
    const unread = labelEvidence([{ slug: 'loop', chunks: [] }], [loop]);
    expect(describeFound(unread, ['loop'])[0].quote).toEqual({ text: 'About loops.', section: null });
    expect(describeFound(evidence, [])).toEqual([]);
  });

  it('is the one the component shows, and otherwise that of the best passage', () => {
    expect(sections('null')).toEqual(['One', null]);
    expect(sections('{"use":"passage","passage":"P2"}')).toEqual(['Two', null]);
    expect(sections('{"use":"steps","list":"L1"}')).toEqual(['One', 'Four']);
    expect(
      sections('{"use":"compare","notes":["docs","loop"],"points":[{"about":"A","passages":["P2","P3"]}]}'),
    ).toEqual(['Two', null]);
  });
});
