// Reads what `/api/chat` sends. Everything is checked before it is used, because a saved conversation
// can be older than this code.
import type {
  AnswerComponent,
  AnswerExtras,
  AnswerNote,
  AnswerSection,
  FoundNote,
  Quote,
} from './chat-components';
import { isSafeNoteSlug } from './chat-format';

export type ChatEvent =
  | { type: 'sources'; notes: FoundNote[] }
  | { type: 'text'; text: string }
  | { type: 'extras'; extras: AnswerExtras }
  /** The model gave no answer, or its answer was cut short. Nothing follows. */
  | { type: 'error' }
  /** The answer is complete. The stream may stay open a little longer, while the answer is saved. */
  | { type: 'end' };

/**
 * The events of one answer, in the order they arrive. An answer that broke off gives neither `error`
 * nor `end`. Anything unknown is skipped.
 */
export async function* readChatStream(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let unread = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      unread += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = unread.split(/\r?\n/);
      unread = done ? '' : (lines.pop() ?? '');
      for (const line of lines) {
        const event = readLine(line);
        if (event) yield event;
      }
      if (done) return;
    }
  } finally {
    // Tells the server that nobody is listening any more. Does nothing after the end.
    void reader.cancel().catch(() => {});
  }
}

function readLine(line: string): ChatEvent | null {
  if (!line.startsWith('data:')) return null;
  const data = line.slice('data:'.length).trim();
  if (data === '[DONE]') return { type: 'end' };

  let event: Record<string, unknown>;
  try {
    event = fieldsOf(JSON.parse(data));
  } catch {
    return null;
  }
  if (event.error) return { type: 'error' };
  if (Array.isArray(event.sources)) return { type: 'sources', notes: readFoundNotes(event.sources) };
  const extras = readExtras(event);
  if (extras) return { type: 'extras', extras };

  const [choice] = Array.isArray(event.choices) ? event.choices : [];
  const text = fieldsOf(fieldsOf(choice).delta).content;
  return typeof text === 'string' && text ? { type: 'text', text } : null;
}

export function readFoundNotes(value: unknown): FoundNote[] {
  return readNotes(value).map(([note, fields]) => ({ ...note, quote: readQuote(fields.quote) }));
}

/** What comes after an answer's text, or null when `value` isn't that. */
export function readExtras(value: unknown): AnswerExtras | null {
  const { used, component, suggestions } = fieldsOf(value);
  if (!Array.isArray(used)) return null;
  return {
    used: readNotes(used).map(([note, fields]) => ({ ...note, section: readSection(fields.section) })),
    component: readComponent(component),
    suggestions: Array.isArray(suggestions)
      ? suggestions.filter((question) => typeof question === 'string' && question !== '')
      : [],
  };
}

/**
 * Only checks that it is a component at all. The server filled it in from the notes; what draws it
 * must skip a `use` it doesn't know.
 */
function readComponent(value: unknown): AnswerComponent | null {
  return typeof fieldsOf(value).use === 'string' ? (value as AnswerComponent) : null;
}

/** Notes that can be linked to, each with the fields it was read from. */
function readNotes(value: unknown): [AnswerNote, Record<string, unknown>][] {
  if (!Array.isArray(value)) return [];
  return value.map(fieldsOf).flatMap((fields) => {
    const { slug, title, category, publishedAt, minutes } = fields;
    if (typeof slug !== 'string' || !isSafeNoteSlug(slug)) return [];
    if (typeof title !== 'string' || !title) return [];
    const note: AnswerNote = {
      slug,
      title,
      category: typeof category === 'string' ? category : null,
      publishedAt: typeof publishedAt === 'string' ? publishedAt : null,
      minutes: typeof minutes === 'number' ? minutes : 1,
    };
    return [[note, fields] as [AnswerNote, Record<string, unknown>]];
  });
}

function readQuote(value: unknown): Quote | null {
  const { text, section } = fieldsOf(value);
  return typeof text === 'string' && text ? { text, section: readSection(section) } : null;
}

function readSection(value: unknown): AnswerSection {
  const { id, title } = fieldsOf(value);
  return typeof id === 'string' && typeof title === 'string' ? { id, title } : null;
}

/** The fields of an object, or none. */
function fieldsOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}
