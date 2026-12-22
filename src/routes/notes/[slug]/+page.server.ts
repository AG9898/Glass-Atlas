import { loadNotePage } from '$lib/server/note-page';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => loadNotePage(params.slug);
