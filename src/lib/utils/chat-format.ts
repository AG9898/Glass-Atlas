import { stripWikiLinks } from './wiki-links';

/**
 * Escapes the five HTML-significant characters in `value`.
 * Exported so other chat-safe formatting helpers (e.g. source snippets) can
 * reuse the same escaping rules instead of duplicating them.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Default character cap for chat source-popup snippets. */
const SOURCE_SNIPPET_MAX_LENGTH = 200;

/**
 * Builds a safe, deterministic snippet string for the chat source-popup
 * contract from raw retrieved note text (a chunk excerpt or takeaway).
 *
 * Collapses internal whitespace/newlines to single spaces, truncates to
 * `maxLength` characters with an ellipsis when needed, and HTML-escapes the
 * result. Truncation happens before escaping so multi-byte HTML entities are
 * never split. Source text always comes from retrieval candidates already
 * selected for prompt assembly — never from LLM output.
 */
export function buildSourceSnippet(text: string, maxLength = SOURCE_SNIPPET_MAX_LENGTH): string {
  const collapsed = stripWikiLinks(text).replace(/\s+/g, ' ').trim();
  if (collapsed.length === 0) return '';

  const truncated =
    collapsed.length > maxLength ? `${collapsed.slice(0, maxLength).trimEnd()}…` : collapsed;

  return escapeHtml(truncated);
}

/**
 * Client-side shape of the chat source-popup contract, mirroring the
 * server's `ChatSource` type in `src/lib/server/chat.ts`. Kept as a separate
 * declaration here (rather than imported) so this module — and anything that
 * imports it, like `Chat.svelte` — never pulls in `$lib/server/**`.
 */
export type ChatSource = {
  /** URL-safe slug identifying the note; re-validated before linking. */
  slug: string;
  /** Human-readable note title. Not pre-escaped — render via normal text interpolation. */
  title: string;
  /** HTML-escaped excerpt (see `buildSourceSnippet`); safe to render via `{@html}` as-is. */
  snippet: string;
};

/**
 * Parses the trailing chat SSE source-metadata event (`{ sources: [...] }`)
 * appended by `POST /api/chat` after the citable LLM path completes.
 *
 * Returns `null` when `payload` is not a sources event at all (e.g. a normal
 * token chunk), so callers can fall back to ordinary token extraction.
 * Returns a (possibly empty) array when `payload` does carry a `sources`
 * field, filtering out any entry with an unsafe slug or a non-string/empty
 * title or snippet. The server already applies these same rules in
 * `buildChatSources`, but the wire payload is untrusted input from the
 * client's perspective, so it is re-validated here rather than trusted blindly.
 */
export function parseChatSourcesEvent(payload: unknown): ChatSource[] | null {
  if (typeof payload !== 'object' || payload === null) return null;

  const sources = (payload as { sources?: unknown }).sources;
  if (!Array.isArray(sources)) return null;

  return sources.filter((entry): entry is ChatSource => {
    if (typeof entry !== 'object' || entry === null) return false;

    const { slug, title, snippet } = entry as Record<string, unknown>;
    return (
      typeof slug === 'string' &&
      isSafeNoteSlug(slug) &&
      typeof title === 'string' &&
      title.length > 0 &&
      typeof snippet === 'string' &&
      snippet.length > 0
    );
  });
}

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
 * check used by both the chat renderer and the server-side fallback builder.
 */
export function isSafeNoteSlug(value: string): boolean {
  return /^[a-z0-9][a-z0-9-]*$/.test(value);
}

/**
 * The suggested showcase prompt offered as a one-click chip in the chat UI.
 * `POST /api/chat` matches this exact question (case-insensitively) and
 * returns an author-curated reply, so the client chip and the server lane
 * must share this constant — never duplicate the string on either side.
 */
export const SUGGESTED_CHAT_PROMPT = 'How does this site work?';

// Matches [[slug]] and [[slug|display text]]
const WIKI_LINK_RE = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
// Matches markdown links to local note pages only: [Label](/notes/slug)
const NOTE_MARKDOWN_LINK_RE = /\[([^\]]+)\]\((\/notes\/([a-z0-9-]+))\)/g;
// Markdown links to a small allowlist of internal non-note pages.
const INTERNAL_PAGE_LINK_RE = /\[([^\]]+)\]\(\/(how-it-works)\)/g;
// Single-asterisk italics only (intentionally excludes **bold**)
const ITALIC_RE = /(^|[^*])\*([^*\n]+)\*(?!\*)/g;

/**
 * Converts trusted chat markdown-lite into safe HTML for rendering in the chat UI.
 * Supported:
 * - *italic*
 * - [[slug]] / [[slug|label]]
 * - [label](/notes/slug)
 * - [label](/how-it-works) (allowlisted internal pages only)
 */
export function renderChatMessageHtml(content: string): string {
  let html = escapeHtml(content);

  html = html.replace(WIKI_LINK_RE, (raw, slugRaw: string, labelRaw?: string) => {
    const slug = slugRaw.trim().toLowerCase();
    if (!isSafeNoteSlug(slug)) return raw;

    const label = (labelRaw ?? slugRaw).trim();
    return `<a href="/notes/${slug}" class="ga-chat__note-link">${label}</a>`;
  });

  html = html.replace(NOTE_MARKDOWN_LINK_RE, (_raw, label: string, _path: string, slug: string) => {
    if (!isSafeNoteSlug(slug)) return label;
    return `<a href="/notes/${slug}" class="ga-chat__note-link">${label}</a>`;
  });

  html = html.replace(INTERNAL_PAGE_LINK_RE, (_raw, label: string, page: string) => {
    return `<a href="/${page}" class="ga-chat__note-link">${label}</a>`;
  });

  html = html.replace(ITALIC_RE, '$1<em>$2</em>');
  html = html.replace(/\n/g, '<br>');

  return html;
}
