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
 * A component the chat can draw, with everything in it, or null. One that is broken anywhere is left
 * out whole: half a comparison would mislead.
 */
function readComponent(value: unknown): AnswerComponent | null {
  const { use, ...fields } = fieldsOf(value);
  switch (use) {
    case 'compare': {
      const notes = readList(fields.notes, 2, 2, readComponentNote);
      const points = readList(fields.points, 1, 3, (point) => {
        const { about, quotes } = fieldsOf(point);
        const pair = readList(quotes, 2, 2, readQuote);
        return isText(about) && pair ? { about, quotes: pair as [Quote, Quote] } : null;
      });
      return notes && points && areDistinct(notes)
        ? { use, notes: notes as [AnswerNote, AnswerNote], points }
        : null;
    }
    case 'path': {
      const stops = readList(fields.stops, 2, 4, (stop) => {
        const { note: noteFields, why, linkWords } = fieldsOf(stop);
        const note = readComponentNote(noteFields);
        if (!note || !isText(why) || !(linkWords === null || isText(linkWords))) return null;
        return { note, why, linkWords };
      });
      return stops && areDistinct(stops.map(({ note }) => note)) ? { use, stops } : null;
    }
    case 'passage': {
      const note = readComponentNote(fields.note);
      const quote = readQuote(fields.quote);
      const [before, after] = [fields.before, fields.after].map((texts) =>
        readList(texts, 0, Infinity, (text) => (isText(text) ? text : null)),
      );
      return note && quote && before && after ? { use, note, quote, before, after } : null;
    }
    default:
      return null;
  }
}

/** Every item, or null when one can't be read or there are too few or too many. */
function readList<T>(value: unknown, min: number, max: number, read: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length < min || value.length > max) return null;
  const items = value.map(read);
  return items.every((item) => item !== null) ? (items as T[]) : null;
}

/** Unlike in a list of notes, the reading time has to be there: a reading path adds them up. */
function readComponentNote(value: unknown): AnswerNote | null {
  const { minutes } = fieldsOf(value);
  return Number.isSafeInteger(minutes) && Number(minutes) > 0 ? readNote(value) : null;
}

const areDistinct = (notes: AnswerNote[]) => new Set(notes.map(({ slug }) => slug)).size === notes.length;

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/** Notes that can be linked to, each with the fields it was read from. */
function readNotes(value: unknown): [AnswerNote, Record<string, unknown>][] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const note = readNote(item);
    return note ? [[note, fieldsOf(item)] as [AnswerNote, Record<string, unknown>]] : [];
  });
}

function readNote(value: unknown): AnswerNote | null {
  const { slug, title, category, publishedAt, minutes } = fieldsOf(value);
  if (typeof slug !== 'string' || !isSafeNoteSlug(slug)) return null;
  if (typeof title !== 'string' || !title) return null;
  return {
    slug,
    title,
    category: typeof category === 'string' ? category : null,
    publishedAt: typeof publishedAt === 'string' ? publishedAt : null,
    minutes: typeof minutes === 'number' ? minutes : 1,
  };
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
