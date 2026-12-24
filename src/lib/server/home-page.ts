import { listPublishedNoteTexts, type PublishedNoteText } from '$lib/server/db/notes';
import { linkedNotes } from '$lib/server/note-page';
import type { ExampleAnswer } from '$lib/utils/chat-components';
import { readExtras } from '$lib/utils/chat-stream';
import { findNoteConnections, type NoteConnection } from '$lib/utils/note-connections';
import { MAX_CHAIN_NOTES } from '$lib/utils/note-panes';
import { countWords, readingMinutes } from '$lib/utils/note-text';
import { parseWikiLinks } from '$lib/utils/wiki-links';
import savedExample from './home-example.json';

const MAX_LINKED_NOTES = 3;

export type HomePage = Awaited<ReturnType<typeof loadHomePage>>;

/** Everything the home page shows of the notes, and nothing else: bodies stay on the server. */
export async function loadHomePage() {
  const published = await listPublishedNoteTexts();
  const connections = findNoteConnections(published);

  return {
    /** How many notes are published. */
    count: published.length,
    /** Newest first. */
    latest: published.slice(0, MAX_CHAIN_NOTES).map((note) => ({
      slug: note.slug,
      title: note.title,
      takeaway: note.takeaway,
      category: note.category,
      publishedAt: note.publishedAt?.toISOString() ?? null,
      minutes: readingMinutes(countWords(note.body)),
    })),
    /** Between all published notes, because an answer can bring in an older one. */
    connections: connections.map(({ sourceSlug, targetSlug, words }) => ({ sourceSlug, targetSlug, words })),
    /** The notes that the latest one links with, its own links first. */
    linked: published.length === 0 ? [] : linkedTo(published[0].slug, published, connections),
    example: readExample(published),
  };
}

function linkedTo(
  slug: string,
  published: readonly PublishedNoteText[],
  connections: readonly NoteConnection[],
) {
  return linkedNotes(slug, connections)
    .slice(0, MAX_LINKED_NOTES)
    .flatMap(({ slug, links }) => {
      const note = published.find((other) => other.slug === slug);
      return note ? [{ slug, title: note.title, category: note.category, words: links[0].words }] : [];
    });
}

/**
 * The answer in home-example.json, one the chat gave without its first sentence. Null when a note in it isn't published.
 * To change it, replace the file: `question`, `answer`, and `extras` as the chat saves them.
 */
function readExample(published: readonly PublishedNoteText[]): ExampleAnswer | null {
  const { question, answer } = savedExample;
  const extras = readExtras(savedExample.extras);
  if (!extras) return null;

  const isPublished = (slug: string) => published.some((note) => note.slug === slug);
  // Every note in the extras, wherever its component keeps them
  const shown = [...JSON.stringify(extras).matchAll(/"slug":"([^"]+)"/g)].map(([, slug]) => slug);
  const linked = parseWikiLinks(answer).map(({ slug }) => slug);
  return [...shown, ...linked].every(isPublished) ? { question, answer, extras } : null;
}
