// Small facts about a note's text. Client-safe and pure.

const WORDS_PER_MINUTE = 230;

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Whole minutes, never less than one. */
export function readingMinutes(words: number): number {
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

/** "1 minute", "4 minutes". */
export function minutesInWords(minutes: number): string {
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' });

/** "June 8, 2026", from an ISO date. Says so when there is none. */
export function dateInWords(publishedAt: string | null): string {
  const date = new Date(publishedAt ?? NaN);
  return Number.isNaN(date.getTime()) ? 'No date recorded' : dateFormat.format(date);
}

/** The same for the newest note: "Latest note, June 8, 2026". */
export function latestDateInWords(publishedAt: string | null): string {
  return `Latest note, ${publishedAt ? dateInWords(publishedAt) : 'no date recorded'}`;
}

const NUMBER_WORDS =
  'no one two three four five six seven eight nine ten eleven twelve'.split(' ');

/** Counts in sentences: words up to twelve, then figures. Zero is "no". */
export function numberWord(count: number): string {
  return NUMBER_WORDS[count] ?? String(count);
}

/** "A", "A and B", or "A, B and C". */
export function listInWords(items: readonly string[]): string {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Splits text so that every place `term` appears, in any letter case, can be marked. */
export function splitMatches(text: string, term: string): { text: string; hit: boolean }[] {
  if (!term) return [{ text, hit: false }];
  const pattern = new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'iu');
  // split() with one group puts the matches at the odd positions
  return text
    .split(pattern)
    .map((part, i) => ({ text: part, hit: i % 2 === 1 }))
    .filter((part) => part.text);
}
