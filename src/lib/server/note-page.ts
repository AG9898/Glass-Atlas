import { error } from '@sveltejs/kit';
import {
  getNoteBySlug,
  getNoteConnections,
  getRelatedNotes,
  listPublishedNoteCatalog,
} from '$lib/server/db/notes';
import { renderMarkdown } from '$lib/server/markdown';
import type { NoteConnection } from '$lib/utils/note-connections';
import { readHeadings } from '$lib/utils/note-markdown';
import { countWords, readingMinutes } from '$lib/utils/note-text';

const MAX_SIMILAR_NOTES = 3;
const CONTENTS_DEPTH = 3;

/**
 * Everything NoteDetail.svelte shows for one note, and nothing else: bodies and embeddings stay on the
 * server. Every other note in it is published, whatever the note itself is.
 *
 * Answers 404 for a draft unless `drafts` is set, which only the admin preview may do.
 */
export async function loadNotePage(slug: string, { drafts = false } = {}) {
  const [note, published] = await Promise.all([getNoteBySlug(slug), listPublishedNoteCatalog()]);
  if (!note || (note.status !== 'published' && !drafts)) error(404, 'Note not found');

  const titles = new Map(published.map(({ slug, title }) => [slug, title]));
  const categories = new Map(published.map(({ slug, category }) => [slug, category]));
  const [bodyHtml, connections, related] = await Promise.all([
    renderMarkdown(note.body, titles, categories),
    getNoteConnections(note),
    getRelatedNotes(slug, published.length), // all of them, because the linked ones are taken out below
  ]);

  const linked = linkedNotes(slug, connections).flatMap(({ slug, links }) => {
    const other = published.find((entry) => entry.slug === slug);
    if (!other) return [];
    const { title, takeaway, category } = other;
    return [{ slug, title, takeaway, category, links }];
  });

  const similar = related
    .filter((entry) => !linked.some((other) => other.slug === entry.slug))
    .slice(0, MAX_SIMILAR_NOTES)
    .map(({ slug, title, category, publishedAt }) => ({ slug, title, category, publishedAt }));

  // Some notes start with their own title as a heading. The page already shows the title.
  const { headings, hasOpening } = readHeadings(note.body, titles);
  const repeatsTitle = !hasOpening && headings[0]?.title === note.title.trim();
  const contents = headings
    .slice(repeatsTitle ? 1 : 0)
    .filter(({ depth }) => depth <= CONTENTS_DEPTH)
    .map(({ id, title, depth }) => ({ id, title, isSub: depth === CONTENTS_DEPTH }));
  if (hasOpening || repeatsTitle) contents.unshift({ id: 'opening', title: 'Opening', isSub: false });

  return {
    note: {
      slug: note.slug,
      title: note.title,
      takeaway: note.takeaway,
      category: note.category,
      tags: note.tags,
      image: note.image,
      mediaType: note.mediaType,
      publishedAt: note.publishedAt,
      series: note.series,
      minutes: readingMinutes(countWords(note.body)),
    },
    bodyHtml,
    repeatsTitle,
    contents,
    linked,
    similar,
  };
}

/** The notes this one links with, its own links first, each once with the words of every link. */
export function linkedNotes(slug: string, connections: readonly NoteConnection[]) {
  const own = connections.filter(({ sourceSlug }) => sourceSlug === slug);
  const incoming = connections.filter(({ targetSlug }) => targetSlug === slug);
  const notes = new Map<string, Pick<NoteConnection, 'sourceSlug' | 'words' | 'sentence' | 'wordsStart'>[]>();
  for (const { sourceSlug, targetSlug, words, sentence, wordsStart } of [...own, ...incoming]) {
    const other = sourceSlug === slug ? targetSlug : sourceSlug;
    notes.set(other, [...(notes.get(other) ?? []), { sourceSlug, words, sentence, wordsStart }]);
  }
  return [...notes].map(([slug, links]) => ({ slug, links }));
}
