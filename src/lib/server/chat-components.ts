// Answer components. After its answer the model may add one block that picks a component by id:
//
//   <<<atlas
//   {"used":["slug-a"],"component":{"use":"passage","passage":"P2"}}
//   atlas>>>
//
// In the order a request needs them: labelEvidence() decides which ids exist, holdBackBlock() keeps
// the block away from the visitor, readBlock() checks it and builds what is shown, and buildExtras()
// puts that together with the used notes and what to ask next.
//
// Everything the model writes is hostile until checked here. It chooses from the ids it was given.
// Titles, dates, quotes, links and lists always come from the published notes.
import type {
  AnswerComponent,
  AnswerExtras,
  AnswerNote,
  AnswerSection,
  FoundNote,
  Quote,
} from '$lib/utils/chat-components';
import { isSafeNoteSlug } from '$lib/utils/chat-format';
import { findNoteConnections, sentenceStarts, type NoteConnection } from '$lib/utils/note-connections';
import { parseNote, readText, type NoteNode, type TextSpan } from '$lib/utils/note-markdown';
import { MAX_MAP_NOTES } from '$lib/utils/note-panes';
import { countWords, readingMinutes } from '$lib/utils/note-text';
import { parseWikiLinks } from '$lib/utils/wiki-links';
import type { NoteEvidence } from './chat';
import type { PublishedNoteText } from './db/notes';
import { chunkBodyBySectionAndParagraph } from './embeddings';

const OPEN = '<<<atlas';
const CLOSE = 'atlas>>>';

/** Well over twice the longest valid block. */
const MAX_BLOCK_LENGTH = 4000;
const MAX_QUOTE_LENGTH = 320;
const MAX_ABOUT_LENGTH = 40;
const MAX_WHY_LENGTH = 140;
const MAX_STEPS = 20;
const MAX_LISTS = 5;
const MAX_SUGGESTIONS = 2;

// ---------------------------------------------------------------------------
// What the model may choose from
// ---------------------------------------------------------------------------

type Passage = { note: AnswerNote; quote: Quote; before: string[]; after: string[] };
export type NumberedList = Pick<Extract<AnswerComponent, { use: 'steps' }>, 'note' | 'section' | 'parts'>;

/** The ids that exist in one request's prompt, and what each stands for. */
export type LabelledEvidence = {
  notes: ReadonlyMap<string, AnswerNote>;
  /** By id: `P1`, `P2`… */
  passages: ReadonlyMap<string, Passage>;
  /** The passage id for a retrieved chunk's own `id`. A chunk that can't be quoted has none. */
  passageIds: ReadonlyMap<number, string>;
  /** By id: `L1`, `L2`… */
  lists: ReadonlyMap<string, NumberedList>;
  published: readonly PublishedNoteText[];
};

/**
 * Gives ids to the passages and numbered lists of the notes in a prompt. `evidence` is every note in
 * that prompt; `published` is listPublishedNoteTexts(). Notes that aren't published are left out.
 *
 * Only what can be shown gets an id: a passage needs a paragraph with a sentence that fits in a
 * quote, and must still be in the note as it was when it was indexed.
 */
export function labelEvidence(
  evidence: readonly Pick<NoteEvidence, 'slug' | 'chunks'>[],
  published: readonly PublishedNoteText[],
): LabelledEvidence {
  const titles = titlesOf(published);
  const notes = new Map<string, AnswerNote>();
  const passages = new Map<string, Passage>();
  const passageIds = new Map<number, string>();
  const lists = new Map<string, NumberedList>();

  for (const { slug, chunks } of evidence) {
    const source = published.find((entry) => entry.slug === slug);
    if (!source || !isSafeNoteSlug(slug)) continue;
    const note: AnswerNote = {
      slug,
      title: source.title,
      category: source.category,
      publishedAt: source.publishedAt?.toISOString() ?? null,
      minutes: readingMinutes(countWords(source.body)),
    };
    notes.set(slug, note);

    const content = readNote(source, titles);
    for (const chunk of chunks) {
      const passage = findPassage(content, chunk);
      if (!passage) continue;
      const id = `P${passages.size + 1}`;
      passages.set(id, { note, ...passage });
      passageIds.set(chunk.id, id);
    }
    for (const list of content.lists) {
      if (lists.size < MAX_LISTS) lists.set(`L${lists.size + 1}`, { note, ...list });
    }
  }
  return { notes, passages, passageIds, lists, published };
}

/** A paragraph, or anything else as a gap: `text` is empty when it can't be shown. */
type Block = {
  text: string;
  spans: TextSpan[];
  section: AnswerSection;
  lines: [first: number, last: number];
};

type NoteContent = {
  blocks: Block[];
  lists: Omit<NumberedList, 'note'>[];
  /** Where each indexed chunk of the body is, by its `chunkIndex`. */
  chunks: { text: string; lines: [first: number, last: number] }[];
};

function readNote(source: PublishedNoteText, titles: ReadonlyMap<string, string>): NoteContent {
  const body = source.body.replace(/\r\n?/g, '\n');
  const showsDraft = draftCheck(body, titles);
  /** Empty for any other kind of node, and for text that would show a draft. */
  const read = (node: NoteNode | undefined, type = 'paragraph') => {
    const content = node?.type === type ? readText(node) : null;
    return content && !showsDraft(content.text) ? content : { text: '', spans: [] };
  };

  const blocks: Block[] = [];
  const lists: NoteContent['lists'] = [];
  let section: AnswerSection = null;

  for (const [i, node] of (parseNote(body, titles).children ?? []).entries()) {
    if (node.type === 'heading') {
      const title = read(node, 'heading').text;
      // The page hides a first heading that repeats the title, so a link can't go to it.
      const isHidden = i === 0 && title === source.title.trim();
      section = title && !isHidden ? { id: String(node.data?.hProperties?.id), title } : null;
      continue;
    }

    if (node.type === 'list' && node.ordered) {
      const steps = (node.children ?? []).map((item) => {
        const { text, spans } = read(item.children?.[0]);
        return text.length <= MAX_QUOTE_LENGTH ? text : text.slice(0, quoteEnd(text, spans));
      });
      const part = { intro: introTo(blocks[blocks.length - 1], section), steps };
      const last = lists[lists.length - 1];
      const nextNumber = (last?.parts.flatMap(({ steps }) => steps).length ?? 0) + 1;
      if ((node.start ?? 1) === 1) lists.push({ section, parts: [part] });
      else if (last?.section === section && node.start === nextNumber) last.parts.push(part);
    }

    for (const inner of node.type === 'blockquote' ? (node.children ?? []) : [node]) {
      const lines: Block['lines'] = [inner.position?.start.line ?? 0, inner.position?.end.line ?? 0];
      blocks.push({ ...read(inner), section, lines });
    }
  }

  return {
    blocks,
    lists: lists.filter(({ parts }) => {
      const steps = parts.flatMap(({ steps }) => steps);
      return steps.length > 1 && steps.length <= MAX_STEPS && steps.every(Boolean);
    }),
    chunks: findChunks(body),
  };
}

/** The line that leads into a list: the last sentence of the paragraph just above, if it ends in a colon. */
function introTo(above: Block | undefined, section: AnswerSection): string | null {
  if (!above || above.section !== section || !above.text.endsWith(':')) return null;
  const starts = sentenceStarts(above.text, above.spans);
  const intro = above.text.slice(starts[starts.length - 1]);
  return intro.length <= MAX_QUOTE_LENGTH ? intro : null;
}

/**
 * Finds the lines each chunk came from, by cutting the body up again. Between chunks there are only
 * blank lines and headings. The heading stored with a chunk isn't used: a `#` inside a code block
 * counts as one there.
 */
function findChunks(body: string): NoteContent['chunks'] {
  const lines = body.split('\n').map((line) => line.replace(/\s+/g, ' ').trim());
  let at = 0;
  return chunkBodyBySectionAndParagraph(body).map(({ chunkText }) => {
    while (at < lines.length && !(lines[at] && chunkText.startsWith(lines[at]))) at += 1;
    const first = at + 1;
    let length = -1;
    while (at < lines.length && length < chunkText.length) {
      length += lines[at].length + 1;
      at += 1;
    }
    return { text: chunkText, lines: [first, at] };
  });
}

function findPassage(
  { blocks, chunks }: NoteContent,
  chunk: NoteEvidence['chunks'][number],
): Omit<Passage, 'note'> | null {
  const place = chunks[chunk.chunkIndex];
  if (place?.text !== chunk.chunkText) return null;

  for (const [i, { text, spans, section, lines }] of blocks.entries()) {
    if (lines[0] < place.lines[0] || lines[1] > place.lines[1]) continue;
    const end = quoteEnd(text, spans);
    if (end === 0) continue;
    const textBeside = (block: Block | undefined) => (block?.section === section ? block.text : '');
    return {
      quote: { text: text.slice(0, end), section },
      before: [textBeside(blocks[i - 1])].filter(Boolean),
      after: [text.slice(end).trim(), textBeside(blocks[i + 1])].filter(Boolean),
    };
  }
  return null;
}

/**
 * Where a quote from the start of `text` ends: after the last whole sentence that fits, or 0 when none
 * does. A line that only leads into something else ("They have:") isn't a sentence.
 */
function quoteEnd(text: string, spans: TextSpan[]): number {
  let end = 0;
  for (const start of [...sentenceStarts(text, spans), text.length]) {
    const quote = text.slice(0, start).trimEnd();
    if (quote.length > MAX_QUOTE_LENGTH) break;
    if (!/[:;,–—-]$/.test(quote)) end = quote.length;
  }
  return end;
}

function titlesOf(published: readonly PublishedNoteText[]): Map<string, string> {
  return new Map(published.map(({ slug, title }) => [slug, title]));
}

/**
 * Says whether text from this body shows the slug of a note that isn't published. A `[[slug]]` with no
 * words of its own does; the note page shows it as plain text, but a component must not.
 */
function draftCheck(body: string, titles: ReadonlyMap<string, string>): (text: string) => boolean {
  const drafts = parseWikiLinks(body)
    .filter(({ slug, text }) => slug && (!text || text === slug) && !titles.has(slug))
    .map(({ slug }) => slug);
  return (text) => drafts.some((slug) => text.includes(slug));
}

// ---------------------------------------------------------------------------
// The stream
// ---------------------------------------------------------------------------

/**
 * Sends an answer's text on as it arrives, up to the block. Nothing from the marker onward is sent,
 * however the bytes are split. Spaces and anything that could be the start of the marker wait until
 * the next text settles it.
 *
 * Takes and gives the chat's event format. Only text and the closing `[DONE]` go through. If there was
 * a block, `onBlock` gets it, cut short if it is too long, before the stream closes. An answer that
 * fails or is stopped never gets that far.
 */
export function holdBackBlock(
  upstream: ReadableStream<Uint8Array>,
  onBlock: (block: string) => void,
): ReadableStream<Uint8Array> {
  const reader = upstream.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let unread = '';
  let held = '';
  let inBlock = false;
  let stopped = false;

  /** Adds text to what is held and returns the part that is safe to send. */
  const release = (text: string): string => {
    held += text;
    const sent = inBlock ? '' : textBeforeBlock(held);
    inBlock ||= new RegExp(OPEN, 'i').test(held);
    held = held.slice(sent.length);
    if (inBlock) held = held.trimStart().slice(0, MAX_BLOCK_LENGTH + 1);
    return sent;
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const send = (data: string) => controller.enqueue(encoder.encode(`data: ${data}\n\n`));
      const sendText = (content: string) =>
        send(JSON.stringify({ choices: [{ delta: { content }, finish_reason: null, index: 0 }] }));

      while (true) {
        const { done, value } = await reader.read();
        // Stopping ends a waiting read as if the answer were complete.
        if (stopped) return;
        unread += decoder.decode(value, { stream: !done });
        const lines = unread.split('\n');
        unread = done ? '' : (lines.pop() ?? '');

        const text = release(lines.map(readEventText).join(''));
        if (text) sendText(text);
        if (done) {
          if (inBlock) onBlock(held);
          // An answer can end in "<", but "<<<" and more is a marker that was cut off.
          else if (held && !held.trimStart().startsWith('<<<')) sendText(held);
          send('[DONE]');
          controller.close();
        }
        if (done || text) return;
      }
    },
    cancel(reason) {
      stopped = true;
      return reader.cancel(reason);
    },
  });
}

/** The start of an answer that can be shown: up to the block, or to what could become its marker. */
export function textBeforeBlock(answer: string): string {
  const marker = answer.search(new RegExp(OPEN, 'i'));
  return answer.slice(0, marker >= 0 ? marker : answer.length - possibleMarker(answer)).trimEnd();
}

/** How many characters at the end of `text` could be the start of the marker. */
function possibleMarker(text: string): number {
  let length = Math.min(OPEN.length - 1, text.length);
  while (length > 0 && !OPEN.startsWith(text.slice(-length).toLowerCase())) length -= 1;
  return length;
}

function readEventText(line: string): string {
  if (!line.startsWith('data:')) return '';
  try {
    const event = JSON.parse(line.slice(5)) as { choices?: { delta?: { content?: unknown } }[] };
    const content = event.choices?.[0]?.delta?.content;
    return typeof content === 'string' ? content : '';
  } catch {
    return ''; // [DONE], or not an event
  }
}

// ---------------------------------------------------------------------------
// The block
// ---------------------------------------------------------------------------

/** Its message is logged, so it must never hold anything the model wrote. */
class InvalidBlock extends Error {}

function reject(reason: string): never {
  throw new InvalidBlock(reason);
}

/**
 * Checks the model's block and fills in its component from the notes. Any problem drops the component
 * and logs the reason. `used` is checked separately: null means show the retrieved sources instead.
 */
export function readBlock(
  block: string,
  evidence: LabelledEvidence,
): { used: string[] | null; component: AnswerComponent | null } {
  const attempt = <T>(what: string, read: () => T): T | null => {
    try {
      return read();
    } catch (error) {
      const reason = error instanceof InvalidBlock ? error.message : 'unexpected error';
      console.warn(`[chat] Dropped ${what}:`, reason);
      return null;
    }
  };

  const fields = attempt('the block after an answer', () => parseBlock(block));
  if (!fields) return { used: null, component: null };
  return {
    used: attempt('the used notes', () =>
      pickNotes(fields.used, 1, evidence.notes.size, evidence).map(({ slug }) => slug),
    ),
    component: attempt('a component', () =>
      fields.component == null ? null : buildComponent(fields.component, evidence),
    ),
  };
}

function parseBlock(block: string): Record<string, unknown> {
  if (block.length > MAX_BLOCK_LENGTH) reject('too long');
  const content = block.slice(OPEN.length).trim();
  if (new RegExp(OPEN, 'i').test(content)) reject('more than one block');
  if (content.slice(-CLOSE.length).toLowerCase() !== CLOSE) reject('not closed, or text after it');

  // Small models tend to leave out the last bracket. The rest is checked as usual.
  const json = content.slice(0, -CLOSE.length);
  let value = parseJson(json);
  if (value === undefined) value = parseJson(`${json}}`);
  if (value === undefined) reject('not JSON');
  return readFields(value, ['used', 'component']);
}

/** Undefined when it isn't JSON. The parser's own message isn't passed on, because it quotes the text. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function buildComponent(value: unknown, evidence: LabelledEvidence): AnswerComponent {
  const use = value !== null && typeof value === 'object' && 'use' in value ? value.use : null;
  switch (use) {
    case 'compare': {
      const fields = readFields(value, ['use', 'notes', 'points']);
      const [a, b] = pickNotes(fields.notes, 2, 2, evidence);
      const points = readItems(fields.points, 1, 3, 'points').map((point) => {
        const { about, passages } = readFields(point, ['about', 'passages']);
        const picked = readItems(passages, 2, 2, 'passages').map((id) =>
          pick(id, evidence.passages, 'passage'),
        );
        const [first, second] = [a, b].map(
          (note) => picked.find((passage) => passage.note === note) ?? reject('not one passage from each note'),
        );
        return {
          about: readPlainText(about, MAX_ABOUT_LENGTH),
          quotes: [first.quote, second.quote] as [Quote, Quote],
        };
      });
      checkDistinct(points.map(({ about }) => about.toLowerCase()));
      return { use, notes: [a, b], points };
    }
    case 'path': {
      const fields = readFields(value, ['use', 'notes']);
      const stops = readItems(fields.notes, 2, 4, 'notes').map((stop) => {
        const { note, why } = readFields(stop, ['note', 'why']);
        return { note: pick(note, evidence.notes, 'note'), why: readPlainText(why, MAX_WHY_LENGTH) };
      });
      const slugs = stops.map(({ note }) => note.slug);
      checkDistinct(slugs);
      const connections = connectionsAmong(slugs, evidence.published);
      return {
        use,
        stops: stops.map((stop, i) => {
          const pair = [slugs[i - 1], slugs[i]];
          const link = connections.find(
            ({ sourceSlug, targetSlug }) => pair.includes(sourceSlug) && pair.includes(targetSlug),
          );
          return { ...stop, linkWords: link?.words ?? null };
        }),
      };
    }
    case 'timeline': {
      const fields = readFields(value, ['use', 'notes']);
      const notes = pickNotes(fields.notes, 3, 7, evidence);
      const dated = notes.filter(({ publishedAt }) => publishedAt !== null);
      if (dated.length < 2) reject('fewer than two dated notes');
      dated.sort((a, b) => Date.parse(a.publishedAt ?? '') - Date.parse(b.publishedAt ?? ''));
      const undated = notes.filter(({ publishedAt }) => publishedAt === null);
      return {
        use,
        stops: [...dated, ...undated].map((note) => ({ note, quote: quoteFrom(note, evidence) })),
      };
    }
    case 'passage': {
      const { passage } = readFields(value, ['use', 'passage']);
      return { use, ...pick(passage, evidence.passages, 'passage') };
    }
    case 'map': {
      const fields = readFields(value, ['use', 'notes']);
      const notes = pickNotes(fields.notes, 2, MAX_MAP_NOTES, evidence);
      const slugs = notes.map(({ slug }) => slug);
      return { use, notes, connections: connectionsAmong(slugs, evidence.published) };
    }
    case 'steps': {
      const { list } = readFields(value, ['use', 'list']);
      return { use, ...pick(list, evidence.lists, 'list') };
    }
    default:
      return reject('unknown component');
  }
}

/** What a note says, on a timeline or as a source: its first passage in the prompt, or else its takeaway. */
function quoteFrom(note: AnswerNote, { passages, published }: LabelledEvidence): Quote | null {
  for (const passage of passages.values()) if (passage.note === note) return passage.quote;
  const takeaway = published.find(({ slug }) => slug === note.slug)?.takeaway?.trim() ?? '';
  const text = takeaway.slice(0, quoteEnd(takeaway, []));
  return text ? { text, section: null } : null;
}

function connectionsAmong(
  slugs: readonly string[],
  published: readonly PublishedNoteText[],
): NoteConnection[] {
  const titles = titlesOf(published);
  return findNoteConnections(published).filter(({ sourceSlug, targetSlug, sentence }) => {
    if (!slugs.includes(sourceSlug) || !slugs.includes(targetSlug)) return false;
    const source = published.find(({ slug }) => slug === sourceSlug);
    return !!source && !draftCheck(source.body, titles)(sentence);
  });
}

// ---------------------------------------------------------------------------
// What is shown with an answer
// ---------------------------------------------------------------------------

/** The notes that were found for a question, for the `sources` event. In the order of the prompt. */
export function describeFound(evidence: LabelledEvidence, found: readonly string[]): FoundNote[] {
  return [...evidence.notes.values()]
    .filter(({ slug }) => found.includes(slug))
    .map((note) => ({ ...note, quote: quoteFrom(note, evidence) }));
}

/**
 * `block` is null when the model wrote none. `found` is the slugs of the notes that were found for the
 * question: they count as used when the model doesn't say which it used. `asked` is what the visitor
 * has asked so far.
 */
export function buildExtras(
  block: string | null,
  evidence: LabelledEvidence,
  found: readonly string[],
  asked: readonly string[],
): AnswerExtras {
  const read = block === null ? null : readBlock(block, evidence);
  const slugs = read?.used ?? found;
  const component = read?.component ?? null;
  const sections = sectionsShown(component);
  // In the order of the prompt, which is best match first.
  const used = [...evidence.notes.values()]
    .filter(({ slug }) => slugs.includes(slug))
    .map((note) => ({
      ...note,
      section: sections.get(note.slug) ?? quoteFrom(note, evidence)?.section ?? null,
    }));
  return {
    used,
    component,
    suggestions: suggestQuestions(used, asked, evidence.published, slugsShownTogether(component)),
  };
}

/** The sections a component takes its text from, by note, so that the note's pane names the same one. */
function sectionsShown(component: AnswerComponent | null): Map<string, AnswerSection> {
  switch (component?.use) {
    case 'compare':
      return new Map(
        component.notes.map(({ slug }, i) => [slug, component.points[0].quotes[i].section]),
      );
    case 'passage':
      return new Map([[component.note.slug, component.quote.section]]);
    case 'steps':
      return new Map([[component.note.slug, component.section]]);
    default:
      return new Map();
  }
}

/** A comparison or a map already shows how its notes connect. */
function slugsShownTogether(component: AnswerComponent | null): string[] {
  return component?.use === 'compare' || component?.use === 'map'
    ? component.notes.map(({ slug }) => slug)
    : [];
}

/** Questions about how two of the used notes link, except for pairs that were asked about or shown. */
function suggestQuestions(
  used: readonly AnswerNote[],
  asked: readonly string[],
  published: readonly PublishedNoteText[],
  shown: readonly string[],
): string[] {
  const titles = titlesOf(published);
  const isAsked = (pair: string[]) =>
    asked.some((question) => pair.every((title) => question.toLowerCase().includes(title.toLowerCase())));

  const pairs = new Map<string, string[]>();
  for (const { sourceSlug, targetSlug } of connectionsAmong(used.map(({ slug }) => slug), published)) {
    if (shown.includes(sourceSlug) && shown.includes(targetSlug)) continue;
    const pair = [sourceSlug, targetSlug].map((slug) => titles.get(slug) ?? slug);
    const key = [sourceSlug, targetSlug].sort().join(' ');
    if (!pairs.has(key) && !isAsked(pair)) pairs.set(key, pair);
  }
  return [...pairs.values()]
    .slice(0, MAX_SUGGESTIONS)
    .map(([source, target]) => `How does "${source}" connect to "${target}"?`);
}

// ---------------------------------------------------------------------------
// Checks. Each returns the value it accepted.
// ---------------------------------------------------------------------------

function readFields(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) reject('not an object');
  if (Object.keys(value).some((field) => !allowed.includes(field))) reject('unknown field');
  return value as Record<string, unknown>;
}

function readItems(value: unknown, min: number, max: number, what: string): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    reject(`wrong number of ${what}`);
  }
  return value;
}

function pick<T>(id: unknown, known: ReadonlyMap<string, T>, what: string): T {
  return (typeof id === 'string' ? known.get(id) : undefined) ?? reject(`unknown ${what}`);
}

function pickNotes(value: unknown, min: number, max: number, { notes }: LabelledEvidence): AnswerNote[] {
  const picked = readItems(value, min, max, 'notes').map((slug) => pick(slug, notes, 'note'));
  checkDistinct(picked);
  return picked;
}

function checkDistinct(values: readonly unknown[]): void {
  if (new Set(values).size !== values.length) reject('something is repeated');
}

/** Markup, links, line breaks and invisible characters. */
const NOT_PLAIN = /[<>`*[\]{}\\\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]|:\/\/|\bwww\.|&#?\w+;/iu;

function readPlainText(value: unknown, maxLength: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) reject('missing text');
  if (text.length > maxLength) reject('text too long');
  if (NOT_PLAIN.test(text)) reject('text is not plain');
  return text;
}
