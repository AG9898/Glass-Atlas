// The six components an answer can show, as the browser gets them. Client-safe, types only.
//
// The model picks a component and which notes, passages or list go in it. Everything here except
// `about` and `why` was then filled in from the published notes by src/lib/server/chat-components.ts.
// All of it is plain text. Show it as text, never with {@html}.
import type { NoteConnection } from './note-connections';

export type AnswerNote = {
  slug: string;
  title: string;
  category: string | null;
  /** An ISO date, or null when no date was recorded. Say so; never guess one. */
  publishedAt: string | null;
  /** Reading time, as on the note page. */
  minutes: number;
};

/** `/notes/{slug}#{id}` goes to it. Null is the top of the note, before its first heading. */
export type AnswerSection = { id: string; title: string } | null;

/** The author's own words. */
export type Quote = { text: string; section: AnswerSection };

export type AnswerComponent =
  | {
      use: 'compare';
      notes: [AnswerNote, AnswerNote];
      /** One to three. `quotes` follow the order of `notes`. `about` is the model's. */
      points: { about: string; quotes: [Quote, Quote] }[];
    }
  | {
      use: 'path';
      /**
       * Two to four, in reading order. `why` is the model's. `linkWords` are the author's words that
       * link this note with the one before it, or null when the two don't link.
       */
      stops: { note: AnswerNote; why: string; linkWords: string | null }[];
    }
  | {
      use: 'timeline';
      /** Three to seven, at least two of them dated. Oldest first, then the undated ones. */
      stops: { note: AnswerNote; quote: Quote | null }[];
    }
  | {
      use: 'passage';
      note: AnswerNote;
      quote: Quote;
      /** The text on either side of the quote in the same section, one entry per paragraph. */
      before: string[];
      after: string[];
    }
  | {
      use: 'map';
      /** Two to five. `connections` can be passed straight to note-panes.ts. */
      notes: AnswerNote[];
      connections: NoteConnection[];
    }
  | {
      use: 'steps';
      note: AnswerNote;
      section: AnswerSection;
      /**
       * Usually one part. More when the author broke off a list and carried on its numbers. `intro` is
       * the line that leads into a part, such as "The extended version would continue:".
       */
      parts: { intro: string | null; steps: string[] }[];
    };
