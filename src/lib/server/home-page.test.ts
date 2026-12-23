/** What the home page is given, for any number of notes. The layout is checked in a browser. */
import { DrizzleQueryError } from 'drizzle-orm';
import { render } from 'svelte/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NoteColumns from '$lib/components/NoteColumns.svelte';
import { listPublishedNoteTexts, type PublishedNoteText } from '$lib/server/db/notes';
import { load } from '../../routes/+page.server';
import savedExample from './home-example.json';
import { loadHomePage } from './home-page';

vi.mock('$lib/server/db/notes', () => ({ listPublishedNoteTexts: vi.fn() }));

const note = (slug: string, body = '', extra: Partial<PublishedNoteText> = {}): PublishedNoteText => ({
  slug,
  title: `The ${slug} note`,
  body: `Secret source. ${body}`,
  takeaway: `About ${slug}`,
  category: 'tooling',
  publishedAt: new Date('2026-06-08T12:00:00Z'),
  ...extra,
});
const publish = (...notes: PublishedNoteText[]) => vi.mocked(listPublishedNoteTexts).mockResolvedValue(notes);
const many = (count: number) => Array.from({ length: count }, (_, i) => note(`n${i}`));

const EXAMPLE_SLUGS = [
  ...new Set([...JSON.stringify(savedExample).matchAll(/"slug":"([^"]+)"|\[\[([^\]|]+)/g)].map((m) => m[1] ?? m[2])),
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  return () => vi.restoreAllMocks();
});

describe('the notes on the home page', () => {
  it.each([
    [0, 0],
    [1, 1],
    [3, 3],
    [7, 7],
    [20, 7],
  ])('with %i published, shows the latest %i and counts them all', async (count, shown) => {
    publish(...many(count));
    const home = await loadHomePage();
    expect(home.count).toBe(count);
    expect(home.latest.map(({ slug }) => slug)).toEqual(many(shown).map(({ slug }) => slug));
    expect(listPublishedNoteTexts).toHaveBeenCalledTimes(1);
  });

  it('never include their text or anything the page does not show', async () => {
    publish({ ...note('a', '[[b|see b]]'), embedding: [0.123] } as PublishedNoteText, note('b'));
    const home = await loadHomePage();
    expect(JSON.stringify(home)).not.toMatch(/Secret|embedding|0\.123/);
    expect(Object.keys(home.latest[0]).sort()).toEqual(
      ['category', 'minutes', 'publishedAt', 'slug', 'takeaway', 'title'].sort(),
    );
    expect(home.connections).toEqual([{ sourceSlug: 'a', targetSlug: 'b', words: 'see b' }]);
  });

  it('keep a note without a date, as null', async () => {
    publish(note('a', '', { publishedAt: null }), note('b'));
    const { latest } = await loadHomePage();
    expect(latest.map(({ publishedAt }) => publishedAt)).toEqual([null, '2026-06-08T12:00:00.000Z']);
  });

  it('come with up to three that the latest one links with, its own links first', async () => {
    publish(note('a', '[[d|to d]] [[c|to c]]'), note('b', '[[a|from b]]'), note('c'), note('d'), note('e', '[[a|from e]]'));
    const { linked } = await loadHomePage();
    expect(linked.map(({ slug, words }) => [slug, words])).toEqual([
      ['d', 'to d'],
      ['c', 'to c'],
      ['b', 'from b'],
    ]);
  });
});

describe('the example answer', () => {
  it('is a whole answer, without the marks the model writes for its component', async () => {
    publish(...EXAMPLE_SLUGS.map((slug) => note(slug)));
    const { example } = await loadHomePage();
    expect(example?.question).toBe(savedExample.question);
    expect(example?.extras.used.length).toBeGreaterThan(0);
    expect(example?.extras.component).not.toBeNull();
    expect(example?.answer).not.toContain('<<<');
  });

  it.each(EXAMPLE_SLUGS)('is left out when %s is not published', async (missing) => {
    publish(...EXAMPLE_SLUGS.filter((slug) => slug !== missing).map((slug) => note(slug)));
    expect((await loadHomePage()).example).toBeNull();
  });

  it('is left out too when its text does not mention the note that is not published', async () => {
    const { used } = savedExample.extras;
    used.push({ ...used[0], slug: 'only-used' });
    try {
      publish(...EXAMPLE_SLUGS.map((slug) => note(slug)));
      expect((await loadHomePage()).example).toBeNull();
    } finally {
      used.pop();
    }
  });
});

describe('loading the page', () => {
  const event = {} as Parameters<typeof load>[0];
  type Loaded = Exclude<Awaited<ReturnType<typeof load>>, void>;

  it('does not wait for the database', () => {
    vi.mocked(listPublishedNoteTexts).mockReturnValue(new Promise(() => {}));
    expect((load(event) as Loaded).home).toBeInstanceOf(Promise);
  });

  it('goes on without notes when the database fails, and logs nothing it says about them', async () => {
    vi.mocked(listPublishedNoteTexts).mockRejectedValue(
      new DrizzleQueryError('select', ['Secret words'], new Error('fetch failed')),
    );
    await expect((load(event) as Loaded).home).resolves.toBeNull();
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('Secret');
  });
});

describe('the notes at both sides of the chat', () => {
  const shown = (slug: string) => ({ slug, title: slug, category: null, publishedAt: null, minutes: 1 });
  const show = (latest: string, used = '', links: [string, string][] = []) =>
    render(NoteColumns, {
      props: {
        latest: [...latest].map(shown),
        connections: links.map(([sourceSlug, targetSlug]) => ({ sourceSlug, targetSlug, words: `${sourceSlug} to ${targetSlug}` })),
        used: [...used].map((slug) => ({ ...shown(slug), section: { id: 'why', title: 'Why' } })),
        isExample: false,
      },
    }).body.replace(/<!--.*?-->/g, '');
  const columns = (html: string) =>
    html
      .split(/class="column/)
      .slice(1)
      .map((column) => [...column.matchAll(/class="out[^"]*" href="\/notes\/(\w)"/g)].map((m) => m[1]).join(''));

  it('are shared out, the newest at the top left', () => {
    expect(columns(show(''))).toEqual([]);
    expect(columns(show('a'))).toEqual(['a']);
    expect(columns(show('abc')).map(({ length }) => length)).toEqual([1, 2]);
    expect(columns(show('abcdefg')).map(({ length }) => length)).toEqual([3, 4]);
    expect(columns(show('abcdefg'))[0][0]).toBe('a');
  });

  it('name the section an answer used, and nothing for the others', () => {
    const html = show('abc', 'b');
    expect(html.match(/In this answer:/g)).toHaveLength(1);
    expect(html).toContain('href="/notes/b#why"');
  });

  it('take in every note an answer used, also when the page has no notes', () => {
    expect([...columns(show('abcdefg', 'uvwxyz')).join('')].sort().join('')).toBe('auvwxyz');
    expect(columns(show('', 'xy')).join('')).toBe('xy');
  });

  it('hold the linking words between two that link, whichever way, and only there', () => {
    expect(show('abcde', '', [['c', 'b']])).toContain('c to b');
    const html = show('abcdefg', '', [['a', 'b']]);
    expect(html.match(/a to b/g)).toHaveLength(1);
    expect(html.match(/\bapart\b/g)).toHaveLength(4); // two columns of 3 and 4 have 5 pairs, and one links
  });
});
