import { json, type RequestHandler } from '@sveltejs/kit';
import { generateSessionToken, hashReturnCode } from '$lib/server/chat-session';
import { listChatMessages, saveHandoffCode } from '$lib/server/db/chat-messages';
import { describeError } from '$lib/server/db/describe-error';
import { answerPreflight, forGuide, readGuideSessionHash } from '$lib/server/guide-session';

export const OPTIONS: RequestHandler = answerPreflight;

/** Makes a code that brings the guide's conversation to this site. See docs/GUIDE_API.md. */
export const POST: RequestHandler = forGuide(async ({ request }) => {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const sessionHash = await readGuideSessionHash(request);
    if (!sessionHash || (await listChatMessages(sessionHash)).length === 0) {
      return json({ error: 'No conversation to hand over' }, { status: 409, headers });
    }
    const code = generateSessionToken();
    await saveHandoffCode(sessionHash, await hashReturnCode(code));
    return json({ code }, { headers });
  } catch (err: unknown) {
    console.error('[guide] Failed to make a code:', describeError(err));
    return json({ error: 'Could not make a code' }, { status: 503, headers });
  }
});
