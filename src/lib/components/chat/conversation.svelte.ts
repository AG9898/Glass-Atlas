// The visitor's conversation, shared by every chat pane on the site. It lives as long as the page
// load, so it survives moving between pages, and an answer keeps arriving meanwhile. The server
// keeps finished answers for 24 hours, which is what a reload brings back.
//
// Only the browser may change it. On the server it would be shared by all visitors.
import type { AnswerComponent, AnswerExtras, FoundNote, UsedNote } from '$lib/utils/chat-components';
import { formatChatLimitMessage } from '$lib/utils/chat-format';
import { readChatStream, readExtras, readFoundNotes } from '$lib/utils/chat-stream';
import { listInWords, minutesInWords, numberWord } from '$lib/utils/note-text';
import { isFramed, takeHandoffCode } from './arrival';
import { READ_KEY, ReadMarks } from './read-marks.svelte';

/** One question and what came back. */
export type Exchange = {
  id: number;
  question: string;
  noteSlug: string | null;
  state: ExchangeState;
  /** The answer so far, as Markdown. Written by the model, so never trusted. */
  text: string;
  /**
   * How much of its words is on screen (`readWords()`), while it is arriving or when it was stopped.
   * Undefined is all of it.
   */
  shown?: number;
  /** When it was asked, by `Date.now()`. Not for a saved one. */
  askedAt?: number;
  /** The notes that were found for the question. Usually there before the text. */
  sources: FoundNote[];
  /** Null until the answer is complete, and for answers that aren't based on notes or the portfolio. */
  extras: AnswerExtras | null;
  /**
   * What the visitor chose in the answer's component, counted from 0: a point in Compare, a note in
   * Timeline, a step, a link in Map, or 1 for an opened Passage. Kept until the page is reloaded, so Back finds the answer as it was.
   */
  choice?: number;
};

export type ExchangeState =
  | 'waiting'
  /** The same, but it has taken a while. */
  | 'waiting-long'
  | 'writing'
  | 'done'
  /** The visitor stopped it. Like everything below, it isn't saved. */
  | 'stopped'
  | 'cut-short'
  /** The search worked, but the model didn't answer. */
  | 'no-answer'
  | 'search-down'
  | 'unreachable';

const LONG_WAIT_MS = 3000;
/** The longest a visitor who goes on to the portfolio waits for the code. */
const HANDOFF_WAIT_MS = 2000;
/** The longest a question waits for a conversation from the portfolio. */
const ARRIVAL_WAIT_MS = 10_000;
/** Tells the other tabs that the conversation was deleted. Holds a time, and nothing about the visitor. */
const DELETED_KEY = 'chat-deleted';

export const isRunning = ({ state }: Exchange): boolean =>
  state === 'waiting' || state === 'waiting-long' || state === 'writing';

/** The notes to show with an answer: the ones it used, or until that is known, the ones found for it. */
export const notesOf = ({ extras, sources }: Exchange): UsedNote[] =>
  extras?.used ?? sources.map(({ quote, ...note }) => ({ ...note, section: quote?.section ?? null }));

export class Conversation {
  /** Oldest first. */
  exchanges = $state<Exchange[]>([]);
  /** The saved conversation has been asked for, and is in `exchanges` if there is one. */
  isLoaded = $state(false);
  /** The visitor has brought a conversation from the portfolio, which is being fetched. */
  isArriving = $state(false);
  /** Why that conversation isn't here. Goes with the next question. */
  arrivalError = $state('');
  /** What is typed in the question box. Kept here so that it moves along to another page. */
  draft = $state('');
  /** Why the last question wasn't answered, when the day's messages are used up. */
  limit = $state<string | null>(null);
  /** An earlier answer the visitor brought back, shown in place of the newest. */
  pickedId = $state<number>();
  /** The notes ticked off in reading paths. */
  readonly readMarks = new ReadMarks();
  /** For screen readers. Changes once when a question is sent and once when its answer is complete.
   *  Ticking a note off in a reading path says what is left, and choosing in a timeline, a map or a
   *  list of steps says what is shown. */
  announcement = $state('');

  #nextId = 1;
  #loaded: Promise<void> | undefined;
  #running: { request: AbortController; exchange: Exchange } | undefined;
  /** Settles once the last answer is saved, so that the next question can follow up on it. */
  #saved: Promise<unknown> = Promise.resolve();
  #deleting: Promise<boolean> | undefined;

  /**
   * Brings back what the server has saved, once, after adding what the visitor brings along. Quiet when
   * there is nothing or the server is down: the chat works without it.
   */
  load(): Promise<void> {
    if (!this.#loaded) {
      this.readMarks.load();
      const code = takeHandoffCode();
      const arrived = code ? this.#arrive(code) : undefined;
      // A question asked meanwhile belongs to the same conversation, and to the cookie that comes with it.
      if (arrived) this.#saved = Promise.all([this.#saved, arrived]);
      this.#loaded = (arrived ? arrived.then(() => this.#fetchSaved()) : this.#fetchSaved()).then(
        () => {
          this.isLoaded = true;
          this.isArriving = false;
        },
      );
      addEventListener('storage', ({ key }) => {
        if (key === READ_KEY) this.readMarks.load();
        if (key !== DELETED_KEY) return;
        this.stop();
        this.exchanges = [];
        this.announcement = '';
      });
      // A page brought back from the browser's cache may have missed that, or lost its answer.
      addEventListener('pageshow', ({ persisted }) => {
        if (!persisted) return;
        this.readMarks.load();
        void this.#fetchSaved(true);
      });
    }
    return this.#loaded;
  }

  /** Exchanges a code from the portfolio, so that the saved conversation has that one too. */
  async #arrive(code: string): Promise<void> {
    this.isArriving = true;
    const response = await fetch('/api/chat/return', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(ARRIVAL_WAIT_MS),
    }).catch(() => null);
    if (response?.ok) return;
    this.arrivalError = 'Your conversation on my portfolio couldn’t be opened here.';
    this.announcement = this.arrivalError;
  }

  /** Sends a question. One that is still being answered is stopped first. */
  async ask(question: string, noteSlug: string | null = null): Promise<void> {
    const asked = question.trim();
    if (!asked) return;
    this.stop();
    this.arrivalError = '';
    this.pickedId = undefined;
    this.#dropUnanswered();
    this.exchanges.push({
      id: this.#nextId++,
      question: asked,
      noteSlug,
      askedAt: Date.now(),
      state: 'waiting',
      text: '',
      sources: [],
      extras: null,
    });
    // Read back, because only the stored one is reactive.
    await this.#run(this.exchanges[this.exchanges.length - 1]);
  }

  /** Asks the question of an answer that was stopped or failed again, in its place. */
  async retry(exchange: Exchange): Promise<void> {
    if (isRunning(exchange) || exchange.state === 'done') return;
    this.stop();
    Object.assign(exchange, { state: 'waiting', text: '', shown: undefined, sources: [], extras: null });
    await this.#run(exchange);
  }

  /** Remembers what the visitor chose in an answer's component. */
  choose(exchange: Exchange, choice: number): void {
    exchange.choice = choice;
  }

  /** Stops the answer that is being written. What is on screen of it stays there, but isn't saved. */
  stop(): void {
    if (!this.#running) return;
    const { request, exchange } = this.#running;
    this.#running = undefined;
    request.abort();
    exchange.state = 'stopped';
    if (exchange.shown === 0) Object.assign(exchange, { text: '', shown: undefined });
    this.announcement = 'Stopped.';
  }

  /** Deletes the conversation, here and on the server. False when that failed; then nothing changes. */
  delete(): Promise<boolean> {
    this.stop();
    this.#deleting ??= this.#delete().finally(() => (this.#deleting = undefined));
    return this.#deleting;
  }

  async #delete(): Promise<boolean> {
    const deleted = this.exchanges.map(({ id }) => id);
    const response = await fetch('/api/chat', { method: 'DELETE' }).catch(() => null);
    if (!response?.ok) {
      this.announcement = 'The conversation couldn’t be deleted.';
      return false;
    }
    // A question asked in the meantime is waiting for this, and belongs to the new conversation.
    this.exchanges = this.exchanges.filter(({ id }) => !deleted.includes(id));
    this.#dropOldMarks();
    if (!this.#running) this.announcement = 'The conversation is deleted.';
    try {
      localStorage.setItem(DELETED_KEY, String(Date.now()));
    } catch {
      // Without storage the other tabs keep showing it until they are reloaded.
    }
    return true;
  }

  /**
   * A one-time code that opens a copy of this conversation on adenguo.com. Null when there is none
   * within two seconds. Only for the address of the link: never keep it, show it or log it.
   */
  async makeHandoffCode(): Promise<string | null> {
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        request.abort();
        resolve(null);
      }, HANDOFF_WAIT_MS);
    });
    const code = await Promise.race([this.#fetchHandoffCode(request.signal).catch(() => null), waited]);
    clearTimeout(timer);
    return code;
  }

  async #fetchHandoffCode(signal: AbortSignal): Promise<string | null> {
    // The answer with the link in it may still be on its way into the database. One that is being
    // written now isn't waited for: leaving the page stops it.
    if (!this.#running) await this.#saved;
    if (signal.aborted) return null;
    const response = await fetch('/api/chat/handoff', { method: 'POST', signal });
    if (!response.ok) return null;
    const { code } = Object(await response.json()) as { code?: unknown };
    return typeof code === 'string' && code !== '' ? code : null;
  }

  /** Read marks belong to the conversation: they go with the last reading path that has the note. */
  #dropOldMarks(): void {
    this.readMarks.keepOnly(
      this.exchanges.flatMap(({ extras }) =>
        extras?.component?.use === 'path' ? extras.component.stops.map(({ note }) => note.slug) : [],
      ),
    );
  }

  /** Leaves out questions that got no text at all, now that there is a new one. */
  #dropUnanswered(): void {
    this.exchanges = this.exchanges.filter(({ state, text }) => state === 'done' || text !== '');
  }

  async #run(exchange: Exchange): Promise<void> {
    const request = new AbortController();
    this.#running = { request, exchange };
    this.limit = null;
    this.announcement = 'Looking through the notes.';
    const longWait = setTimeout(() => {
      if (exchange.state === 'waiting') exchange.state = 'waiting-long';
    }, LONG_WAIT_MS);

    let finished = () => {};
    const previous = Promise.all([this.#saved, this.#deleting]);
    this.#saved = new Promise<void>((resolve) => (finished = resolve));
    try {
      await previous;
      if (!request.signal.aborted) await this.#receive(exchange, request.signal);
    } catch {
      // Stopped, or the connection failed.
      if (!request.signal.aborted && isRunning(exchange)) {
        this.#finish(exchange, exchange.text ? 'cut-short' : 'unreachable');
      }
    } finally {
      clearTimeout(longWait);
      finished();
    }
  }

  async #receive(exchange: Exchange, signal: AbortSignal): Promise<void> {
    const { question: message, noteSlug } = exchange;
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, noteSlug }),
      signal,
    });

    if (response.status === 429) {
      const limit = formatChatLimitMessage(await response.json().catch(() => null));
      if (signal.aborted) return;
      this.#running = undefined;
      this.exchanges = this.exchanges.filter(({ id }) => id !== exchange.id);
      this.draft ||= message;
      this.limit = this.announcement = limit;
      return;
    }
    if (!response.ok || !response.body) return this.#finish(exchange, 'search-down');

    for await (const event of readChatStream(response.body)) {
      if (signal.aborted) return;
      switch (event.type) {
        case 'sources':
          exchange.sources = event.notes;
          break;
        case 'text':
          exchange.text += event.text;
          exchange.state = 'writing';
          break;
        case 'extras':
          exchange.extras = event.extras;
          break;
        case 'error':
          this.#finish(exchange, exchange.text ? 'cut-short' : 'no-answer');
          break;
        case 'end':
          this.#finish(exchange, exchange.text ? 'done' : 'no-answer');
          break;
      }
    }
    // The stream ended without saying how.
    if (!signal.aborted && isRunning(exchange)) {
      this.#finish(exchange, exchange.text ? 'cut-short' : 'no-answer');
    }
  }

  #finish(exchange: Exchange, state: ExchangeState): void {
    if (!isRunning(exchange)) return;
    exchange.state = state;
    if (this.#running?.exchange === exchange) this.#running = undefined;
    this.announcement = describeOutcome(exchange);
  }

  /** `replace` also takes away what the server no longer has. */
  async #fetchSaved(replace = false): Promise<void> {
    // The portfolio shows the conversation beside the frame already.
    if (isFramed) return;
    try {
      const response = await fetch('/api/chat', { cache: 'no-store' });
      if (!response.ok) return;
      const saved = readSaved(await response.json()).map((exchange) => ({
        ...exchange,
        id: this.#nextId++,
      }));
      if (replace && !this.#running) {
        this.exchanges = saved;
        this.#dropOldMarks();
        return;
      }
      // Questions asked in the meantime may be in both.
      const isHere = (exchange: Exchange) =>
        this.exchanges.some(({ question, text }) => question === exchange.question && text === exchange.text);
      this.exchanges = [...saved.filter((exchange) => !isHere(exchange)), ...this.exchanges];
      this.#dropOldMarks();
    } catch {
      // Offline, or the server is down. Asking a question will say so.
    }
  }
}

function describeOutcome({ state, extras }: Exchange): string {
  switch (state) {
    case 'done': {
      const titles = extras?.used.map(({ title }) => title) ?? [];
      const ready = `Answer ready${describeComponent(extras?.component)}.`;
      if (extras?.portfolio?.isSource) return `${ready} From my portfolio.`;
      return titles.length > 0 ? `${ready} From ${listInWords(titles)}.` : ready;
    }
    case 'cut-short':
      return 'The answer was cut short.';
    case 'no-answer':
      return 'The model didn’t answer.';
    case 'search-down':
      return 'The search isn’t working right now.';
    case 'unreachable':
      return 'The question didn’t reach the site.';
    default:
      return '';
  }
}

function describeComponent(component: AnswerComponent | null | undefined): string {
  switch (component?.use) {
    case 'compare':
      return `, with two notes compared on ${listInWords(component.points.map(({ about }) => about))}`;
    case 'path': {
      const minutes = component.stops.reduce((sum, { note }) => sum + note.minutes, 0);
      return `, with a reading path of ${numberWord(component.stops.length)} notes, ${minutesInWords(minutes)} in all`;
    }
    case 'passage':
      return `, with a passage from ${component.note.title}`;
    case 'timeline':
      return `, with a timeline of ${numberWord(component.stops.length)} notes`;
    case 'steps': {
      const count = component.parts.flatMap(({ steps }) => steps).length;
      return `, with ${numberWord(count)} steps from ${component.note.title}`;
    }
    case 'map':
      return `, with a map of ${numberWord(component.notes.length)} notes`;
    default:
      return '';
  }
}

/** `{ messages }` from `GET /api/chat`, where each question is followed by its answer. */
export function readSaved(body: unknown): Omit<Exchange, 'id'>[] {
  const { messages } = Object(body) as { messages?: unknown };
  if (!Array.isArray(messages)) return [];
  return messages.flatMap((message: unknown, i) => {
    const [asked, answered] = [message, messages[i + 1]].map(
      (saved) => Object(saved) as { role?: unknown; content?: unknown; noteSlug?: unknown; extras?: unknown },
    );
    if (asked.role !== 'user' || answered.role !== 'assistant') return [];
    if (typeof asked.content !== 'string' || typeof answered.content !== 'string') return [];
    return [
      {
        question: asked.content,
        noteSlug: typeof asked.noteSlug === 'string' ? asked.noteSlug : null,
        state: 'done' as const,
        text: answered.content,
        sources: readFoundNotes(Object(answered.extras).sources),
        extras: readExtras(answered.extras),
      },
    ];
  });
}

export const conversation = new Conversation();
