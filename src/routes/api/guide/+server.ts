import { json, type RequestHandler } from '@sveltejs/kit';
import { deleteChatMessages, listChatMessages } from '$lib/server/db/chat-messages';
import { describeError } from '$lib/server/db/describe-error';
import {
  answerPreflight,
  forGuide,
  readGuideSessionHash,
  toGuideMessages,
} from '$lib/server/guide-session';

// The visitor's conversation with the guide on adenguo.com. See docs/GUIDE_API.md.

export const OPTIONS: RequestHandler = answerPreflight;

export const GET: RequestHandler = forGuide(async ({ request }) => {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const sessionHash = await readGuideSessionHash(request);
    const messages = sessionHash ? await listChatMessages(sessionHash) : [];
    return json({ messages: toGuideMessages(messages) }, { headers });
  } catch (err: unknown) {
    console.error('[guide] Failed to load a conversation:', describeError(err));
    return json({ error: 'Could not load the conversation' }, { status: 503, headers });
  }
});

export const DELETE: RequestHandler = forGuide(async ({ request }) => {
  try {
    const sessionHash = await readGuideSessionHash(request);
    if (sessionHash) await deleteChatMessages(sessionHash);
    return new Response(null, { status: 204 });
  } catch (err: unknown) {
    console.error('[guide] Failed to delete a conversation:', describeError(err));
    return json({ error: 'Could not delete the conversation' }, { status: 503 });
  }
});
