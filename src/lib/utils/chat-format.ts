import type { AnswerSection } from './chat-components';

/**
 * Words for a 429 from `POST /api/chat`, whose body is `{ error, limit, resetAt }`.
 * Days and times are in the browser's own time zone. A reset time that is
 * missing, invalid or already past gets a general message instead.
 */
export function formatChatLimitMessage(body: unknown, now = new Date()): string {
  const { limit, resetAt } = Object(body) as { limit?: unknown; resetAt?: unknown };
  const used = `You've used today's ${typeof limit === 'number' ? `${limit} ` : ''}messages.`;

  // Rounded up, so the chat is never still closed at the minute shown.
  const minute = 60_000;
  const reset = new Date(
    typeof resetAt === 'string' ? Math.ceil(Date.parse(resetAt) / minute) * minute : NaN,
  );
  if (!(reset > now)) return `${used} You can send more within 24 hours.`;

  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  let day = `on ${reset.toLocaleDateString('en', { month: 'long', day: 'numeric' })}`;
  if (reset.toDateString() === now.toDateString()) day = 'today';
  if (reset.toDateString() === tomorrow.toDateString()) day = 'tomorrow';

  const time = reset.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
  return `${used} You can send more ${day} at ${time}.`;
}

/**
 * Returns `true` when `value` is a safe URL slug for a note page.
 * Slugs must start with a lowercase alphanumeric character and contain only
 * lowercase letters, digits, and hyphens. This is the canonical slug safety
 * check, for the server and the browser.
 */
export function isSafeNoteSlug(value: string): boolean {
  return /^[a-z0-9][a-z0-9-]*$/.test(value);
}

/**
 * The address of a section of a note. Null is the text before its first heading, which the note page
 * calls "Opening".
 */
export function placeInNote(slug: string, section: AnswerSection): string {
  return `/notes/${slug}#${section?.id ?? 'opening'}`;
}

/** What to call a section in a link to it. */
export function sectionName(section: AnswerSection): string {
  return section?.title || 'Opening';
}

/**
 * A suggested question that `POST /api/chat` answers with a reply the author
 * wrote. It matches this exact question (case-insensitively), so the pane and
 * the server must share this constant — never duplicate the string.
 */
export const SUGGESTED_CHAT_PROMPT = 'How does this site work?';
