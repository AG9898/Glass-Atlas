import { describeError } from '$lib/server/db/describe-error';
import { loadHomePage } from '$lib/server/home-page';
import type { PageServerLoad } from './$types';

/**
 * Not awaited, so SvelteKit sends the page at once and the notes when the database answers. A sleeping
 * database takes seconds, and the chat must not wait for it. Null when the notes couldn't be read.
 */
export const load: PageServerLoad = () => ({
  home: loadHomePage().catch((error: unknown) => {
    console.error('[home] The notes could not be loaded:', describeError(error));
    return null;
  }),
});
