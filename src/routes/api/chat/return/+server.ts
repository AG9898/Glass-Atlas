import { json, type RequestHandler } from '@sveltejs/kit';
import {
  generateSessionToken,
  hashReturnCode,
  isValidSessionToken,
  readSessionHash,
  setSessionCookie,
  sha256Hex,
} from '$lib/server/chat-session';
import { exchangeHandoffCode, mergeHandoffCode } from '$lib/server/db/chat-messages';
import { describeError } from '$lib/server/db/describe-error';

/**
 * Exchanges a code from `POST /api/guide/return`: the visitor's conversation here gets the messages it
 * lacks, and a visitor without one gets a session with a copy. `GET /api/chat` then has them.
 */
export const POST: RequestHandler = async ({ request, cookies, url }) => {
  const headers = { 'Cache-Control': 'no-store' };
  // Another site must not be able to add to somebody's conversation.
  if (request.headers.get('origin') !== url.origin) {
    return json({ error: 'Origin not allowed' }, { status: 403, headers });
  }
  const body: unknown = await request.json().catch(() => null);
  const code = (body as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') {
    return json({ error: 'Invalid request body' }, { status: 400, headers });
  }

  try {
    const codeHash = await hashReturnCode(code);
    const known = await readSessionHash(cookies);
    const token = generateSessionToken();
    // Codes are made like tokens.
    const messages = !isValidSessionToken(code)
      ? null
      : known
        ? await mergeHandoffCode(codeHash, known)
        : await exchangeHandoffCode(codeHash, await sha256Hex(token));
    // The same answer whether the code is unknown, used or expired.
    if (!messages) return json({ error: 'Unknown code' }, { status: 404, headers });
    if (!known) setSessionCookie(cookies, url, token);
    return new Response(null, { status: 204, headers });
  } catch (err: unknown) {
    console.error('[chat] Failed to exchange a code:', describeError(err));
    return json({ error: 'Could not load the conversation' }, { status: 503, headers });
  }
};
