import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Note } from '$lib/server/db/notes';
import {
  getNoteBySlug,
  getNoteConnections,
  getRelatedNotes,
  listPublishedNoteCatalog,
} from '$lib/server/db/notes';
import { load as loadPublic } from '../../routes/notes/[slug]/+page.server';
import { load as loadPreview } from '../../routes/admin/notes/[slug]/preview/+page.server';
import { loadNotePage } from './note-page';

vi.mock('$lib/server/db/notes', () => ({
  getNoteBySlug: vi.fn(),
  getNoteConnections: vi.fn(),
  getRelatedNotes: vi.fn(),
  listPublishedNoteCatalog: vi.fn(),
}));

function note(slug: string, extra: Partial<Note> = {}): Note {
  return {
    id: 1,
    slug,
    title: `The ${slug} note`,
    body: 'Hidden **body** source',
    takeaway: `About ${slug}`,
    category: 'tooling',
    tags: null,
    image: null,
    mediaType: 'image-jpeg',
    publishedAt: new Date('2026-06-08T12:00:00Z'),
    series: null,
    status: 'published',
    embedding: [0.123, 0.456],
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
  const words = `${sourceSlug} to ${targetSlug}`;
  return { sourceSlug, targetSlug, words, sentence: `${words}.`, wordsStart: 0, section: null };
}

const PUBLISHED = ['a', 'b', 'c', 'd', 'e', 'f'].map((slug) => note(slug));
const DRAFT = note('plan', { status: 'draft', body: 'Secret [[a]] and [[other-draft|words]]' });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listPublishedNoteCatalog).mockResolvedValue(PUBLISHED);
  vi.mocked(getNoteBySlug).mockImplementation(
    async (slug) => [...PUBLISHED, DRAFT].find((entry) => entry.slug === slug) ?? null,
  );
  vi.mocked(getNoteConnections).mockResolvedValue([]);
  vi.mocked(getRelatedNotes).mockResolvedValue([]);
});

const contentsOf = async (body: string) => {
  vi.mocked(getNoteBySlug).mockResolvedValue(note('a', { body }));
  return loadNotePage('a');
};

describe('who can see a note', () => {
  const publicPage = (slug: string) =>
    loadPublic({ params: { slug } } as Parameters<typeof loadPublic>[0]);
  const preview = (slug: string) =>
    loadPreview({ params: { slug } } as Parameters<typeof loadPreview>[0]);

  it('answers 404 for a draft on the public page, before reading anything about its links', async () => {
    await expect(publicPage('plan')).rejects.toMatchObject({ status: 404 });
    await expect(publicPage('nothing')).rejects.toMatchObject({ status: 404 });
    expect(getNoteConnections).not.toHaveBeenCalled();
    expect(await publicPage('a')).toMatchObject({ note: { slug: 'a' } });
  });

  it('shows a draft in the admin preview, with links to published notes only', async () => {
    const data = (await preview('plan')) as Awaited<ReturnType<typeof loadNotePage>>;
    expect(data.note.slug).toBe('plan');
    expect(data.bodyHtml).toContain('href="/notes/a"');
    expect(data.bodyHtml).not.toContain('other-draft');
    await expect(preview('nothing')).rejects.toMatchObject({ status: 404 });
  });
});

describe('loadNotePage', () => {
  it('lists each linked note once, its own links first, and drops notes that are not published', async () => {
    vi.mocked(getNoteConnections).mockResolvedValue([
      link('c', 'a'),
      link('b', 'a'),
      link('a', 'b'),
      link('a', 'plan'),
      link('c', 'd'),
    ]);
    const { linked } = await loadNotePage('a');
    expect(linked.map(({ slug, links }) => [slug, links.map(({ words }) => words)])).toEqual([
      ['b', ['a to b', 'b to a']],
      ['c', ['c to a']],
    ]);
  });

  it('gives at most three similar notes, none of them already linked', async () => {
    vi.mocked(getNoteConnections).mockResolvedValue([link('b', 'a')]);
    vi.mocked(getRelatedNotes).mockResolvedValue(
      ['b', 'c', 'd', 'e', 'f'].map((slug) => ({ ...note(slug), distance: 0.1 })),
    );
    const { similar } = await loadNotePage('a');
    expect(similar.map(({ slug }) => slug)).toEqual(['c', 'd', 'e']);
  });

  it('sends no Markdown source, embedding, status or id', async () => {
    vi.mocked(getNoteConnections).mockResolvedValue([link('a', 'b')]);
    vi.mocked(getRelatedNotes).mockResolvedValue([{ ...note('c'), distance: 0.1 }]);
    const data = await loadNotePage('a');
    expect(data.bodyHtml).toBe('<p>Hidden <strong>body</strong> source</p>');
    expect(JSON.stringify(data)).not.toMatch(/\*\*body|0\.123|embedding|semantic|"status"|"id":1|distance/);
  });

  it('starts the contents with the opening when text comes before the first heading', async () => {
    const { contents, repeatsTitle } = await contentsOf('Hi\n\n## One\n\n### Sub\n\n#### Deep\n\n## One');
    expect(repeatsTitle).toBe(false);
    expect(contents).toEqual([
      { id: 'opening', title: 'Opening', isSub: false },
      { id: 'section-one', title: 'One', isSub: false },
      { id: 'section-sub', title: 'Sub', isSub: true },
      { id: 'section-one-2', title: 'One', isSub: false },
    ]);
  });

  it('leaves out a first heading that repeats the title', async () => {
    const { contents, repeatsTitle } = await contentsOf('# The a note\n\nHi\n\n## One');
    expect(repeatsTitle).toBe(true);
    expect(contents.map(({ id }) => id)).toEqual(['opening', 'section-one']);
  });

  it('has no opening when the note starts with a section', async () => {
    expect((await contentsOf('## One\n\nHi')).contents.map(({ id }) => id)).toEqual(['section-one']);
  });
});
