import { json, type RequestHandler } from '@sveltejs/kit';
import { generateSessionToken, isValidSessionToken, sha256Hex } from '$lib/server/chat-session';
import { exchangeHandoffCode } from '$lib/server/db/chat-messages';
import { describeError } from '$lib/server/db/describe-error';
import {
  answerPreflight,
  forGuide,
  hashGuideToken,
  toGuideMessages,
} from '$lib/server/guide-session';

export const OPTIONS: RequestHandler = answerPreflight;

/** Exchanges a code from `POST /api/chat/handoff` for a guide session with a copy of the conversation. */
export const POST: RequestHandler = forGuide(async ({ request }) => {
  const headers = { 'Cache-Control': 'no-store' };
  const body: unknown = await request.json().catch(() => null);
  const code = (body as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') {
    return json({ error: 'Invalid request body' }, { status: 400, headers });
  }

  try {
    const token = generateSessionToken();
    // Codes are made like tokens.
    const messages = isValidSessionToken(code)
      ? await exchangeHandoffCode(await sha256Hex(code), await hashGuideToken(token))
      : null;
    // The same answer whether the code is unknown, used or expired.
    if (!messages) return json({ error: 'Unknown code' }, { status: 404, headers });
    return json({ token, messages: toGuideMessages(messages) }, { headers });
  } catch (err: unknown) {
    console.error('[guide] Failed to exchange a code:', describeError(err));
    return json({ error: 'Could not load the conversation' }, { status: 503, headers });
  }
});
