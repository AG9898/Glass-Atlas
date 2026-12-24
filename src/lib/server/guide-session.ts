import { json, type RequestHandler } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { stripWikiLinks } from '$lib/utils/wiki-links';
import { consumeMessage, isValidSessionToken, sha256Hex } from './chat-session';
import { findLimitSessionHash, type SavedChatMessage } from './db/chat-messages';
import type { ChatRateLimitResult } from './db/notes';
import { comesAlone } from './guide-actions';

// Who may call /api/guide, and who is asking. The contract is docs/GUIDE_API.md.

const ALLOWED_ORIGINS_DEFAULT = 'https://adenguo.com';
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

const ALLOWED_ORIGINS = new Set(
  (env.GUIDE_ALLOWED_ORIGINS || ALLOWED_ORIGINS_DEFAULT).split(',').map((origin) => origin.trim()),
);

function isAllowedOrigin(origin: string): boolean {
  // Browsers send "null" for a page without an origin, a sandboxed frame for example.
  if (!URL.canParse(origin)) return false;
  if (LOCAL_HOSTNAMES.has(new URL(origin).hostname)) return env.NODE_ENV === 'development';
  return ALLOWED_ORIGINS.has(origin);
}

/** Wraps a guide route: other origins get a 403, and allowed ones get to read the answer. */
export function forGuide(handler: RequestHandler): RequestHandler {
  return async (event) => {
    const origin = event.request.headers.get('origin');
    const isAllowed = origin !== null && isAllowedOrigin(origin);
    const response = isAllowed
      ? await handler(event)
      : json({ error: 'Origin not allowed' }, { status: 403 });
    response.headers.set('Vary', 'Origin');
    if (isAllowed) response.headers.set('Access-Control-Allow-Origin', origin);
    return response;
  };
}

/** The `OPTIONS` handler of every guide route. */
export const answerPreflight = forGuide(
  () =>
    new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Methods': 'GET, POST, DELETE',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '7200',
      },
    }),
);

/** Hashed apart from the chat's cookies, so neither works in place of the other. */
export function hashGuideToken(token: string): Promise<string> {
  return sha256Hex(`guide:${token}`);
}

/** Who is asking, from the `Authorization` header alone. Null without a valid token. */
export async function readGuideSessionHash(request: Request): Promise<string | null> {
  const token = /^Bearer (.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  return token && isValidSessionToken(token) ? hashGuideToken(token) : null;
}

/** Counts one message. After a handoff it counts against the visitor's limit on Glass Atlas. */
export async function consumeGuideMessage(guideSessionHash: string): Promise<ChatRateLimitResult> {
  return consumeMessage(await findLimitSessionHash(guideSessionHash));
}

/**
 * Messages as the guide gets them, with what an answer of its own did and offered. It has no note
 * pages, so a link to a note becomes its words. The time lets its own copy expire with this one.
 * What is saved about an action that went out alone is for the model, so that has no words here either.
 */
export function toGuideMessages(
  messages: (Pick<SavedChatMessage, 'role' | 'content' | 'createdAt'> & Partial<Pick<SavedChatMessage, 'extras'>>)[],
) {
  return messages.map(({ role, content, extras, createdAt }) => {
    const { action, links = [] } = extras && 'links' in extras ? extras : {};
    const isAlone = action && comesAlone(action);
    return {
      role,
      content: isAlone ? '' : role === 'assistant' ? stripWikiLinks(content) : content,
      at: createdAt.toISOString(),
      ...(action && { action }),
      ...(links.length > 0 && { links }),
    };
  });
}
