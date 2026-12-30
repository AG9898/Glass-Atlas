// Reads what `/api/chat` sends. Everything is checked before it is used, because a saved conversation
// can be older than this code.
import type {
  AnswerComponent,
  AnswerExtras,
  AnswerNote,
  AnswerSection,
  FoundNote,
  PortfolioLink,
  Quote,
} from './chat-components';
import { isSafeNoteSlug } from './chat-format';
import type { NoteConnection } from './note-connections';
import { MAX_MAP_NOTES } from './note-panes';
import { isLocalhost, isPortfolioOrigin, PORTFOLIO_ORIGIN } from './portfolio-link';

/** As in src/lib/server/chat-components.ts. */
const MAX_STEPS = 20;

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
  const { used, component, suggestions, portfolio, links } = fieldsOf(value);
  if (Array.isArray(links)) return readGuideExtras(links);
  if (!Array.isArray(used)) return null;
  const link = readPortfolioLink(portfolio);
  return {
    used: readNotes(used).map(([note, fields]) => ({ ...note, section: readSection(fields.section) })),
    component: readComponent(component),
    suggestions: Array.isArray(suggestions)
      ? suggestions.filter((question) => typeof question === 'string' && question !== '')
      : [],
    ...(link && { portfolio: link }),
  };
}

/** Saved with an answer that the guide on the portfolio gave, before the visitor came here. */
function readGuideExtras(links: unknown[]): AnswerExtras {
  return {
    used: [],
    component: null,
    suggestions: [],
    portfolio: { url: `${PORTFOLIO_ORIGIN}/`, isSource: true },
    links: links.flatMap((link) => {
      const { label, url } = fieldsOf(link);
      if (!isText(label) || typeof url !== 'string' || !/^(https:\/\/|mailto:)/.test(url)) return [];
      // The way here is of no use here.
      return /^https:\/\/glassatlas\.dev\/?$/.test(url) ? [] : [{ label, url }];
    }),
  };
}

/** A link to the portfolio or one page of it, or null. Localhost counts only when this site runs there too. */
function readPortfolioLink(value: unknown): PortfolioLink | null {
  const { label, url, isSource } = fieldsOf(value);
  if (!(label === undefined || isText(label)) || typeof url !== 'string' || !URL.canParse(url)) return null;
  const { origin, pathname } = new URL(url);
  // Nothing but a site and a path, so that no other part can sneak in.
  if (!isPortfolioOrigin(origin, isLocalhost(globalThis.location?.hostname)) || origin + pathname !== url) {
    return null;
  }
  return { ...(label !== undefined && { label }), url, isSource: isSource === true };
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
    case 'timeline': {
      const stops = readList(fields.stops, 3, 7, (stop) => {
        const { note: noteFields, quote: quoteFields } = fieldsOf(stop);
        const note = readComponentNote(noteFields);
        const quote = readQuote(quoteFields);
        return note && (quote || quoteFields === null) ? { note, quote } : null;
      });
      return stops && areDistinct(stops.map(({ note }) => note)) && areInOrder(stops.map(({ note }) => note))
        ? { use, stops }
        : null;
    }
    case 'steps': {
      const note = readComponentNote(fields.note);
      const parts = readList(fields.parts, 1, MAX_STEPS, (part) => {
        const { intro, steps: texts } = fieldsOf(part);
        const steps = readList(texts, 1, MAX_STEPS, (text) => (isText(text) ? text : null));
        return steps && (intro === null || isText(intro)) ? { intro, steps } : null;
      });
      const count = parts?.flatMap(({ steps }) => steps).length ?? 0;
      return note && parts && count >= 2 && count <= MAX_STEPS
        ? { use, note, section: readSection(fields.section), parts }
        : null;
    }
    case 'map': {
      const notes = readList(fields.notes, 2, MAX_MAP_NOTES, readComponentNote);
      if (!notes || !areDistinct(notes)) return null;
      const slugs = notes.map(({ slug }) => slug);
      const connections = readList(fields.connections, 0, slugs.length * (slugs.length - 1), (link) =>
        readConnection(link, slugs),
      );
      const pairs = connections?.map(({ sourceSlug, targetSlug }) => `${sourceSlug} ${targetSlug}`);
      return connections && new Set(pairs).size === connections.length ? { use, notes, connections } : null;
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

/** Oldest first, then the ones without a date. At least two need one, or there is no line to draw. */
function areInOrder(notes: AnswerNote[]): boolean {
  const times = notes.map(({ publishedAt }) => (publishedAt === null ? Infinity : Date.parse(publishedAt)));
  return times[1] < Infinity && times.every((time, i) => time >= (times[i - 1] ?? -Infinity));
}

/** A link between two of the notes, with its words where it says they are. */
function readConnection(value: unknown, slugs: readonly string[]): NoteConnection | null {
  const { sourceSlug, targetSlug, words, sentence, wordsStart, section } = fieldsOf(value);
  const isNote = (slug: unknown): slug is string => slugs.some((known) => known === slug);
  if (!isNote(sourceSlug) || !isNote(targetSlug) || sourceSlug === targetSlug) return null;
  if (!isText(words) || !isText(sentence)) return null;
  const start = Number.isSafeInteger(wordsStart) ? Number(wordsStart) : -1;
  if (start < 0 || !sentence.startsWith(words, start)) return null;
  return { sourceSlug, targetSlug, words, sentence, wordsStart: start, section: readSection(section) };
}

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
