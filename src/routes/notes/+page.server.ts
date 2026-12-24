import { describeError } from '$lib/server/db/describe-error';
import { getNoteConnections, listNotes } from '$lib/server/db/notes';
import { CATEGORIES } from '$lib/utils/note-taxonomy';
import { countWords, readingMinutes } from '$lib/utils/note-text';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
  const topic = url.searchParams.get('topic') ?? '';
  const q = url.searchParams.get('q')?.trim() ?? '';
  const sort = url.searchParams.get('sort') === 'oldest' ? 'oldest' : 'newest';

  // Every published note, newest first: the map, a row's picture and the topic counts need the notes
  // that the filters leave out.
  const [published, found, connections] = await Promise.all([
    listNotes({ status: 'published' }),
    topic || q
      ? listNotes({ status: 'published', topic: topic || undefined, q: q || undefined }).catch(
          (error: unknown) => {
            // SvelteKit logs it, and the original holds the words the visitor searched for.
            throw new Error(describeError(error));
          },
        )
      : null,
    getNoteConnections(),
  ]);

  // Two notes that link both ways are one link here.
  const linked = new Map<string, Set<string>>(published.map(({ slug }) => [slug, new Set()]));
  for (const { sourceSlug, targetSlug } of connections) {
    linked.get(sourceSlug)?.add(targetSlug);
    linked.get(targetSlug)?.add(sourceSlug);
  }

  // Only what a row and the map show: bodies and embeddings stay on the server.
  const all = published.map((note) => {
    const words = countWords(note.body);
    const inTitle = note.title.toLowerCase().includes(q.toLowerCase());
    return {
      slug: note.slug,
      title: note.title,
      takeaway: note.takeaway,
      category: note.category,
      publishedAt: note.publishedAt,
      words,
      minutes: readingMinutes(words),
      /** The tag that made the search find this note, when its title doesn't show why. */
      foundByTag: inTitle
        ? null
        : (note.tags?.find((tag) => tag.toLowerCase().includes(q.toLowerCase())) ?? null),
      /** The category of each note it links with, newest first. */
      linkedCategories: published
        .filter(({ slug }) => linked.get(note.slug)?.has(slug))
        .map(({ category }) => category),
    };
  });
  const rows = found ? all.filter(({ slug }) => found.some((note) => note.slug === slug)) : all;

  return {
    /** The list: the notes that the filters found, in the chosen order. */
    notes: sort === 'oldest' ? [...rows].reverse() : rows,
    /** The map: every published note, newest first. The same objects, so each is sent once. */
    all,
    connections,
    // Topics with notes, and the chosen one even when it has none.
    topics: CATEGORIES.map((category) => ({
      category,
      count: published.filter((note) => note.category === category).length,
    })).filter(({ category, count }) => count > 0 || category === topic),
    topic,
    q,
    sort,
  };
};
