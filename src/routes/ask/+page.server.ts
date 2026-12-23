import { env } from '$env/dynamic/private';
import type { PageServerLoad } from './$types';

/**
 * Whether there may be a saved conversation: `POST /api/chat` sets this cookie with the first question.
 * The page then waits for the conversation, instead of first showing the empty chat. No database here.
 */
export const load: PageServerLoad = ({ cookies }) => ({
  mayHaveChat: cookies.get(env.CHAT_SESSION_COOKIE_NAME ?? 'chat_session') !== undefined,
});
