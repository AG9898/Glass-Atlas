import { stripWikiLinks } from '$lib/utils/wiki-links';
import { buildLexicalSearchTerms, type PublishedNoteCatalogEntry } from './db/notes';

/**
 * Pointing to nearby notes when no note covers the question.
 *
 * Everything here works from what visitors can already see about the published notes: title, slug,
 * category, tags, takeaway and date. Never add a body or a retrieved passage. The model may not answer
 * on this path, and having nothing to answer from is half of what keeps it from trying.
 */

const MAX_FIXED_LINKS = 3;
/** No link the model means to write is longer. Text that looks like one isn't held back past this. */
const MAX_LINK_LENGTH = 300;

/** The published notes, in the order given, as the block the model picks from. */
export function buildNoteIndex(notes: readonly PublishedNoteCatalogEntry[]): string {
  const entries = notes.map(({ slug, title, takeaway, category, tags, publishedAt }) =>
    [
      `Title: ${linkText(title)}`,
      `Slug: ${slug}`,
      publishedAt && `Published: ${publishedAt.toISOString().slice(0, 10)}`,
      category && `Category: ${oneLine(category)}`,
      tags?.length && `Tags: ${oneLine(tags.join(', '))}`,
      takeaway && `What it is about (not evidence): ${oneLine(stripWikiLinks(takeaway))}`,
    ]
      .filter(Boolean)
      .join('\n'),
  );
  return `Note index (all ${notes.length} published notes, newest first):\n\n${entries.join('\n\n')}`;
}

/**
 * The reply when the model gives none. A note counts as close when the question holds every word of one
 * of its tags. Titles and takeaways aren't matched, because their everyday words point to the wrong note.
 */
export function buildFixedSteer(
  question: string,
  notes: readonly PublishedNoteCatalogEntry[],
): string {
  const asked = new Set(buildLexicalSearchTerms(question).map(singular));
  const isAsked = (tag: string) => tag.toLowerCase().split(/[^a-z0-9]+/).every((word) => asked.has(singular(word)));

  const links = notes
    .map((note) => ({ note, matches: (note.tags ?? []).filter(isAsked).length }))
    .filter(({ matches }) => matches > 0)
    .sort((a, b) => b.matches - a.matches)
    .slice(0, MAX_FIXED_LINKS)
    .map(({ note }) => `[[${note.slug}|${linkText(note.title)}]]`);

  if (links.length === 0) {
    return "I couldn't find a note of mine that covers that, or one close enough to point you to.";
  }
  const last = links.pop();
  const closest = links.length > 0 ? `are ${links.join(', ')} and ${last}` : `is ${last}`;
  return `I couldn't find a note of mine that covers that. The closest I can see ${closest}.`;
}

/** Either kind of link the chat turns into an anchor, at the start of the text. */
const LINK = /^\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]|^\[([^[\]\n]+)\]\(([^()\n]*)\)/;
/** Text that could still become one. */
const UNFINISHED_LINK = /^\[(?:\[[^[\]\n]*\]?|[^[\]\n]*(?:\](?:\([^()\n]*)?)?)$/;

/**
 * Checks the links in a reply that arrives in pieces. Call it with each piece, then once with `isEnd`.
 *
 * A link to a published note goes through. Any other keeps its words and loses the link. All other
 * square brackets are dropped, so nothing the model writes can add up to a link that wasn't checked.
 * Only a link that isn't finished yet is held back.
 */
export function createLinkCheck(
  notes: readonly Pick<PublishedNoteCatalogEntry, 'slug' | 'title'>[],
): (piece: string, isEnd?: boolean) => string {
  const titles = new Map(notes.map(({ slug, title }) => [slug, linkText(title)]));
  let held = '';

  const checkLink = ([, target, words, label, url]: RegExpExecArray): string => {
    const slug = (target ?? /^\/notes\/([^/]+)$/.exec(url)?.[1] ?? '').trim().toLowerCase();
    const title = titles.get(slug);
    const text = (label ?? words ?? title ?? target).trim();
    return title === undefined ? text : `[[${slug}|${text || title}]]`;
  };

  return (piece, isEnd = false) => {
    let checked = '';
    let rest = held + piece;
    held = '';
    while (rest) {
      const start = rest.search(/[[\]]/);
      if (start < 0) return checked + rest;
      checked += rest.slice(0, start);
      rest = rest.slice(start);

      const link = LINK.exec(rest);
      if (link) {
        checked += checkLink(link);
        rest = rest.slice(link[0].length);
      } else if (UNFINISHED_LINK.test(rest) && rest.length <= MAX_LINK_LENGTH) {
        if (!isEnd) {
          held = rest;
          return checked;
        }
        // A wiki-link cut off in the middle is mostly slug, which means nothing to a reader.
        if (rest.startsWith('[[')) return checked;
        rest = rest.slice(1);
      } else {
        rest = rest.slice(1);
      }
    }
    return checked;
  };
}

function singular(word: string): string {
  return word.replace(/s$/, '');
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** A title without the characters that would end a link early. */
function linkText(title: string): string {
  return oneLine(title.replace(/[[\]|]/g, ' '));
}
