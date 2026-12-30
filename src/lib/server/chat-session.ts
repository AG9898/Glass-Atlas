import type { Cookies } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { findLimitSessionHash } from './db/chat-messages';
import { consumeChatRateLimit, type ChatRateLimitResult } from './db/notes';

// Who is asking and how much they may ask, for the chat here and the guide on adenguo.com.

const RATE_LIMIT_MAX_DEFAULT = 50;
const RATE_LIMIT_WINDOW_MINUTES_DEFAULT = 1440;

const RATE_LIMIT_MAX = parsePositiveInt(env.CHAT_RATE_LIMIT_MAX, RATE_LIMIT_MAX_DEFAULT);
const RATE_LIMIT_WINDOW_MINUTES = parsePositiveInt(
  env.CHAT_RATE_LIMIT_WINDOW_MINUTES,
  RATE_LIMIT_WINDOW_MINUTES_DEFAULT,
);
const RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_MINUTES * 60 * 1000;
const CHAT_SESSION_COOKIE_NAME = env.CHAT_SESSION_COOKIE_NAME ?? 'chat_session';
const CHAT_SESSION_COOKIE_TTL_SECONDS = 60 * 60 * 24 * 365;

function parsePositiveInt(rawValue: string | undefined, fallback: number): number {
  if (!rawValue) return fallback;
  const parsed = Number.parseInt(rawValue, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

/**
 * Returns a SHA-256 hex digest of `input`.
 * Uses the Web Crypto API (available in Bun and all modern runtimes).
 */
export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A random token. Handoff codes are made the same way. */
export function generateSessionToken(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

export function isValidSessionToken(value: string): boolean {
  return /^[a-f0-9]{32}$/i.test(value);
}

/**
 * Who is asking, from the cookie alone. Null without a valid one: that visitor
 * has no messages, so the database isn't asked.
 */
export async function readSessionHash(cookies: Cookies): Promise<string | null> {
  const token = cookies.get(CHAT_SESSION_COOKIE_NAME);
  return token && isValidSessionToken(token) ? sha256Hex(token) : null;
}

export function setSessionCookie(cookies: Cookies, url: URL, token: string): void {
  cookies.set(CHAT_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: url.protocol === 'https:',
    path: '/',
    maxAge: CHAT_SESSION_COOKIE_TTL_SECONDS,
  });
}

/** The stored form of a code that brings a conversation back here. A code for the other way has another. */
export function hashReturnCode(code: string): Promise<string> {
  return sha256Hex(`return:${code}`);
}

/**
 * Counts one message against a session's daily limit. A session that was made by a handoff, on either
 * site, uses the limit of the one it came from.
 */
export async function consumeMessage(sessionHash: string): Promise<ChatRateLimitResult> {
  return consumeChatRateLimit({
    sessionHash: await findLimitSessionHash(sessionHash),
    maxMessages: RATE_LIMIT_MAX,
    windowMs: RATE_LIMIT_WINDOW_MS,
  });
}
