import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getSemanticIndexDisplay } from '$lib/server/admin/semantic-index-display';
import { deleteNote, listNotes } from '$lib/server/db/notes';

export const load: PageServerLoad = async () => {
  const notes = await listNotes();

  return {
    // Only what the list shows: bodies and embeddings stay on the server.
    notes: notes.map((note) => ({
      slug: note.slug,
      title: note.title,
      status: note.status,
      publishedAt: note.publishedAt,
      createdAt: note.createdAt,
      semanticIndexDisplay: getSemanticIndexDisplay(note),
    })),
  };
};

export const actions: Actions = {
  delete: async ({ request }) => {
    const formData = await request.formData();
    const slug = formData.get('slug');

    if (typeof slug !== 'string' || slug.trim() === '') {
      return fail(400, { message: 'That note couldn’t be found, so nothing is deleted.' });
    }

    await deleteNote(slug);

    return { deleted: slug };
  },
};
