// Which colour a note's pane takes, where panes go on a map, and what order notes sit in.
// Client-safe and pure. This is the only place these are decided.
import { MAP_LAYOUTS, type LayoutBox, type LayoutWidth, type PaneLayout } from './map-layouts';
import type { Category } from './note-taxonomy';

export type TopicColour = 'blue' | 'amber' | 'pink' | 'green';

/** Two notes that link, in either direction. */
export type NoteLink = { sourceSlug: string; targetSlug: string };

export type NoteMapLayout = {
  /** Linked pairs, one per pair of notes however many links they share. `words` follows this order. */
  links: readonly (readonly [slug: string, slug: string])[];
} & Record<LayoutWidth, PaneLayout>;

export const MAX_MAP_NOTES = 5;
export const MAX_CHAIN_NOTES = 7;

const COLOUR_BY_CATEGORY: Record<Category, TopicColour> = {
  architecture: 'blue',
  backend: 'blue',
  databases: 'blue',
  tooling: 'amber',
  engineering: 'amber',
  frontend: 'amber',
  process: 'pink',
  leadership: 'pink',
  career: 'pink',
  devops: 'green',
  security: 'green',
  testing: 'green',
};
const colours = new Map<string, TopicColour>(Object.entries(COLOUR_BY_CATEGORY));

/** The colour for a note's category. Blue when the category is missing or unknown. */
export function topicColour(category: string | null | undefined): TopicColour {
  return colours.get(category ?? '') ?? 'blue';
}

/** The same colour as a CSS value, for `--g`. */
export function topicTint(category: string | null | undefined): string {
  return `var(--topic-${topicColour(category)})`;
}

type AreLinked = (a: string, b: string) => boolean;

function linkLookup(links: readonly NoteLink[]): AreLinked {
  const linked = new Map<string, Set<string>>();
  const add = (from: string, to: string) => {
    const known = linked.get(from);
    if (known) known.add(to);
    else linked.set(from, new Set([to]));
  };
  for (const { sourceSlug, targetSlug } of links) {
    add(sourceSlug, targetSlug);
    add(targetSlug, sourceSlug);
  }
  return (a, b) => a !== b && (linked.get(a)?.has(b) ?? false);
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length < 2) return [[...items]];
  return items.flatMap((item, i) =>
    permutations(items.filter((_, j) => j !== i)).map((rest) => [item, ...rest]),
  );
}

/**
 * Finds the prepared layout for the way these notes link. `panes` and `titles` follow the order of
 * `slugs`. Null unless there are two to five different notes: use mapSet() first, and show a single
 * note as one plain pane.
 */
export function layoutFor(slugs: readonly string[], links: readonly NoteLink[]): NoteMapLayout | null {
  const count = slugs.length;
  if (count < 2 || count > MAX_MAP_NOTES || new Set(slugs).size !== count) return null;

  const areLinked = linkLookup(links);
  const pairs: [number, number][] = [];
  for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) pairs.push([i, j]);

  // A layout is stored under the largest key over all orders of its notes, so look for that order.
  let key = '';
  let order: string[] = [];
  for (const candidate of permutations(slugs)) {
    const bits = pairs.map(([i, j]) => (areLinked(candidate[i], candidate[j]) ? '1' : '0'));
    const candidateKey = `${count}:${bits.join('')}`;
    if (candidateKey > key) {
      key = candidateKey;
      order = candidate;
    }
  }

  const positions = slugs.map((slug) => order.indexOf(slug));
  const reorder = (boxes: readonly LayoutBox[]) => positions.map((position) => boxes[position]);
  const place = ({ rows, panes, titles, words }: PaneLayout): PaneLayout => ({
    rows,
    panes: reorder(panes),
    titles: reorder(titles),
    words,
  });
  return {
    links: pairs
      .filter(([i, j]) => areLinked(order[i], order[j]))
      .map(([i, j]) => [order[i], order[j]] as const),
    wide: place(MAP_LAYOUTS.wide[key]),
    narrow: place(MAP_LAYOUTS.narrow[key]),
  };
}

/**
 * Picks the notes a map can show: all of them up to five, otherwise the five that link to most of the
 * others. Ties go to the note listed first, and both lists keep the given order.
 */
export function mapSet(
  slugs: readonly string[],
  links: readonly NoteLink[],
): { kept: string[]; left: string[] } {
  const notes = [...new Set(slugs)];
  if (notes.length <= MAX_MAP_NOTES) return { kept: notes, left: [] };

  const areLinked = linkLookup(links);
  const linkCount = new Map(
    notes.map((slug) => [slug, notes.filter((other) => areLinked(slug, other)).length]),
  );
  const ranked = [...notes].sort((a, b) => (linkCount.get(b) ?? 0) - (linkCount.get(a) ?? 0));
  const chosen = new Set(ranked.slice(0, MAX_MAP_NOTES));
  return {
    kept: notes.filter((slug) => chosen.has(slug)),
    left: notes.filter((slug) => !chosen.has(slug)),
  };
}

/**
 * Orders notes so that neighbours link as often as possible. Give them newest first: the first note
 * stays first, and ties keep the order closest to the given one. `columnStart` is the position where
 * a second column begins, since the notes either side of it are not neighbours.
 *
 * It tries every order, so only the first seven notes are moved. Any after that stay where they are.
 */
export function chain(
  slugs: readonly string[],
  links: readonly NoteLink[],
  columnStart?: number,
): string[] {
  const areLinked = linkLookup(links);
  const [first, ...rest] = slugs.slice(0, MAX_CHAIN_NOTES);
  let best = slugs.slice(0, MAX_CHAIN_NOTES);
  let bestScore = 0;
  for (const order of permutations(rest)) {
    const candidate = [first, ...order];
    const score = candidate.filter(
      (slug, i) => i > 0 && i !== columnStart && areLinked(candidate[i - 1], slug),
    ).length;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return [...best, ...slugs.slice(MAX_CHAIN_NOTES)];
}

/**
 * The notes to show around an answer: the latest ones, with every note the answer used among them. An
 * older one takes the place of the oldest that wasn't used, so the newest is the last to go.
 */
export function withUsedNotes<T extends { slug: string }>(latest: readonly T[], used: readonly T[]): T[] {
  const notes = [...latest];
  const isUsed = ({ slug }: T) => used.some((note) => note.slug === slug);
  for (const note of used) {
    if (notes.some(({ slug }) => slug === note.slug)) continue;
    const oldestUnused = notes.map(isUsed).lastIndexOf(false);
    if (oldestUnused === -1) notes.push(note);
    else notes[oldestUnused] = note;
  }
  return notes;
}
