import { DrizzleQueryError } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Note } from '$lib/server/db/notes';
import { getNoteConnections, listNotes } from '$lib/server/db/notes';
import { load } from './+page.server';
import type { PageData } from './$types';

vi.mock('$lib/server/db/notes', () => ({
  getNoteConnections: vi.fn(),
  listNotes: vi.fn(),
}));

function note(slug: string, category: string | null, extra: Partial<Note> = {}): Note {
  return {
    id: 1,
    slug,
    title: `The ${slug} note`,
    body: 'secret body words',
    takeaway: `About ${slug}`,
    category,
    tags: null,
    image: null,
    mediaType: 'image-jpeg',
    publishedAt: new Date('2026-06-08T12:00:00Z'),
    series: null,
    status: 'published',
    embedding: [0.1, 0.2],
    semanticIndexStatus: 'current',
    semanticIndexError: null,
    semanticIndexedAt: null,
    semanticIndexSourceUpdatedAt: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...extra,
  };
}

function link(sourceSlug: string, targetSlug: string) {
  return { sourceSlug, targetSlug, words: '', sentence: '', wordsStart: 0, section: null };
}

const ALL = [
  note('a', 'tooling'),
  note('b', 'architecture'),
  note('c', 'devops'),
  note('d', null),
];

async function loadPage(query = '', found = ALL, published = ALL): Promise<PageData> {
  vi.mocked(listNotes).mockImplementation(async (filter) => (filter?.topic || filter?.q ? found : published));
  const event = { url: new URL(`https://glassatlas.dev/notes${query}`) };
  return (await load(event as Parameters<typeof load>[0])) as PageData;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getNoteConnections).mockResolvedValue([link('c', 'a'), link('a', 'c'), link('a', 'b')]);
});

describe('/notes load', () => {
  it('keeps what a visitor searched for out of the error that SvelteKit logs', async () => {
    vi.mocked(listNotes).mockImplementation(async (filter) => {
      if (filter?.q) throw new DrizzleQueryError('select', ['%private words%'], new Error('timed out'));
      return ALL;
    });
    const event = { url: new URL('https://glassatlas.dev/notes?q=private+words') };
    const error = await Promise.resolve(load(event as Parameters<typeof load>[0])).catch((e: unknown) => e);
    expect(error).toEqual(new Error('Database query failed: timed out'));
  });

  it('passes every filter on together and searches published notes only', async () => {
    const data = await loadPage('?topic=tooling&q=%20agent%20&sort=oldest');
    expect(listNotes).toHaveBeenCalledWith({ status: 'published', topic: 'tooling', q: 'agent' });
    expect(data).toMatchObject({ topic: 'tooling', q: 'agent', sort: 'oldest' });
    expect(data.notes.map(({ slug }) => slug)).toEqual(['d', 'c', 'b', 'a']);
  });

  it('treats empty and unknown values as no filter', async () => {
    const data = await loadPage('?topic=&q=&sort=sideways');
    expect(vi.mocked(listNotes).mock.calls).toEqual([[{ status: 'published' }]]);
    expect(data).toMatchObject({ topic: '', q: '', sort: 'newest' });
    expect(data.notes.map(({ slug }) => slug)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('gives each note the colours of the notes it links with, once each and newest first', async () => {
    const { notes } = await loadPage();
    expect(notes.map(({ linkedCategories }) => linkedCategories)).toEqual([
      ['architecture', 'devops'],
      ['tooling'],
      ['tooling'],
      [],
    ]);
    expect(getNoteConnections).toHaveBeenCalledTimes(1);
  });

  it('keeps linked notes that the filters leave out', async () => {
    const { notes } = await loadPage('?topic=tooling', [ALL[0]]);
    expect(notes).toHaveLength(1);
    expect(notes[0].linkedCategories).toEqual(['architecture', 'devops']);
  });

  it('counts topics over every note, and keeps a chosen topic that has none', async () => {
    const { topics } = await loadPage('?topic=security', []);
    expect(topics).toEqual([
      { category: 'architecture', count: 1 },
      { category: 'devops', count: 1 },
      { category: 'tooling', count: 1 },
      { category: 'security', count: 0 },
    ]);
  });

  it('names the tag that matched only when the title does not', async () => {
    const tags = ['llm', 'Agent-loops'];
    const found = [note('x', null, { tags }), note('agents', null, { tags })];
    const { notes } = await loadPage('?q=agent', found, found);
    expect(notes.map(({ foundByTag }) => foundByTag)).toEqual(['Agent-loops', null]);
    expect((await loadPage('', found, found)).notes[0].foundByTag).toBeNull();
  });

  it('gives the map every published note and link, newest first, whatever the filters are', async () => {
    const { notes, all, connections } = await loadPage('?topic=tooling&sort=oldest', [ALL[0]]);
    expect(all.map(({ slug }) => slug)).toEqual(['a', 'b', 'c', 'd']);
    expect(all[0]).toBe(notes[0]); // the same object is only sent once
    expect(connections).toHaveLength(3);
  });

  it('never sends note bodies or embeddings', async () => {
    const data = await loadPage();
    expect(data.notes[0]).toMatchObject({ words: 3, minutes: 1 });
    expect(JSON.stringify(data)).not.toMatch(/secret body|embedding/);
  });
});
