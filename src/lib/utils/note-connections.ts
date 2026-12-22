// Finds the links between notes and the author's words around each one. Client-safe and pure.
import { parseNote, readText, type NoteNode, type TextSpan } from './note-markdown';

/** A link from one published note to another. Fits `NoteLink` in note-panes.ts. */
export type NoteConnection = {
  sourceSlug: string;
  targetSlug: string;
  /** The words that carry the link: the author's, or the target's title when none were written. */
  words: string;
  /** The sentence the words are in, as plain text. */
  sentence: string;
  /** Where `words` begins in `sentence`, which can hold the same words twice. */
  wordsStart: number;
  /** The nearest heading above the link; `/notes/{sourceSlug}#{id}` goes to it. Null before the first heading. */
  section: { id: string; title: string } | null;
};

export type ConnectableNote = { slug: string; title: string; body: string };

/**
 * Finds every link between the given notes, so pass published notes only. Each direction between two
 * notes is one connection, taken from the first link in the source note. Links in code are not links.
 */
export function findNoteConnections(notes: readonly ConnectableNote[]): NoteConnection[] {
  const noteTitles = new Map(notes.map(({ slug, title }) => [slug, title]));
  return notes.flatMap(({ slug, body }) => {
    if (!body.includes('[[')) return []; // saves parsing the note
    const found = new Map<string, NoteConnection>();
    collect(parseNote(body, noteTitles), null, slug, found);
    return [...found.values()];
  });
}

function collect(
  parent: NoteNode,
  section: NoteConnection['section'],
  sourceSlug: string,
  found: Map<string, NoteConnection>,
): void {
  // `section` is local, so a heading inside a quote or list stops counting when that ends.
  for (const node of parent.children ?? []) {
    if (node.type !== 'paragraph' && node.type !== 'heading' && node.type !== 'tableCell') {
      collect(node, section, sourceSlug, found);
      continue;
    }

    const { text, spans } = readText(node);
    if (node.type === 'heading') {
      section = { id: String(node.data?.hProperties?.id), title: text };
    }
    for (const span of spans) {
      const targetSlug = span.noteSlug;
      if (!targetSlug || targetSlug === sourceSlug || found.has(targetSlug)) continue;
      const [from, to] = sentenceAround(text, spans, span);
      found.set(targetSlug, {
        sourceSlug,
        targetSlug,
        words: text.slice(span.start, span.end),
        sentence: text.slice(from, to).trimEnd(),
        wordsStart: span.start - from,
        section,
      });
    }
  }
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
const ABBREVIATION = /(?:^|[\s("'“‘])(?:[Ee]\.g|[Ii]\.e|vs|cf|Mr|Mrs|Ms|Dr)\.\s*$/;

/** Where each sentence begins in text from `readText()`. */
export function sentenceStarts(text: string, spans: TextSpan[]): number[] {
  return [...sentences.segment(text)]
    .map(({ index }) => index)
    .filter((index) => startsSentence(text, spans, index));
}

function sentenceAround(text: string, spans: TextSpan[], link: TextSpan): [from: number, to: number] {
  let from = 0;
  for (const index of sentenceStarts(text, spans)) {
    if (index > link.start) return [from, index];
    from = index;
  }
  return [from, text.length];
}

/** Corrects the segmenter, which doesn't know about links, code or common abbreviations. */
function startsSentence(text: string, spans: TextSpan[], index: number): boolean {
  if (spans.some(({ start, end }) => start < index && index < end)) return false;

  const before = text.slice(0, index);
  if (ABBREVIATION.test(before)) return false;

  // "See Terminal or App? for more": the question mark belongs to the link, not the sentence.
  const lastMark = before.replace(/[\s"'”’)\]]+$/, '').length - 1;
  const markIsInSpan = spans.some(({ start, end }) => start <= lastMark && lastMark < end);
  return !(markIsInSpan && /^\p{Ll}/u.test(text.slice(index)));
}
