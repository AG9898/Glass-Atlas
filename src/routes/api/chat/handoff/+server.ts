import { json, type RequestHandler } from '@sveltejs/kit';
import { generateSessionToken, readSessionHash, sha256Hex } from '$lib/server/chat-session';
import { listChatMessages, saveHandoffCode } from '$lib/server/db/chat-messages';
import { describeError } from '$lib/server/db/describe-error';

/** Makes a code that opens a copy of the visitor's conversation on adenguo.com. See docs/GUIDE_API.md. */
export const POST: RequestHandler = async ({ request, cookies, url }) => {
  const headers = { 'Cache-Control': 'no-store' };
  // The cookie alone doesn't show that this site is asking.
  if (request.headers.get('origin') !== url.origin) {
    return json({ error: 'Origin not allowed' }, { status: 403, headers });
  }

  try {
    const sessionHash = await readSessionHash(cookies);
    if (!sessionHash || (await listChatMessages(sessionHash)).length === 0) {
      return json({ error: 'No conversation to hand over' }, { status: 409, headers });
    }
    const code = generateSessionToken();
    await saveHandoffCode(sessionHash, await sha256Hex(code));
    return json({ code }, { headers });
  } catch (err: unknown) {
    console.error('[chat] Failed to make a handoff code:', describeError(err));
    return json({ error: 'Could not make a code' }, { status: 503, headers });
  }
};
