import { loadNotePage } from '$lib/server/note-page';
import type { PageServerLoad } from './$types';

// The same page as visitors get, for drafts too. hooks.server.ts keeps /admin to the author.
export const load: PageServerLoad = ({ params }) => loadNotePage(params.slug, { drafts: true });
