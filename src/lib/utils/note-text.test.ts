import { describe, expect, it } from 'vitest';
import { countWords, dateInWords, latestDateInWords, listInWords, minutesInWords, numberWord, readingMinutes, splitMatches } from './note-text';

describe('countWords', () => {
  it('counts words across lines and ignores outer space', () => {
    expect(countWords('  One two\n\nthree\tfour ')).toBe(4);
    expect(countWords(' \n ')).toBe(0);
  });
});

describe('readingMinutes', () => {
  it('rounds to whole minutes and never says zero', () => {
    expect([0, 100, 1261, 1267, 2036].map(readingMinutes)).toEqual([1, 1, 5, 6, 9]);
  });
});

describe('dateInWords', () => {
  it('writes the date out, in UTC, and says when there is none', () => {
    expect(dateInWords('2026-06-08T00:00:00.000Z')).toBe('June 8, 2026');
    expect(dateInWords('2026-06-08T23:59:59.000Z')).toBe('June 8, 2026');
    expect([null, 'soon'].map(dateInWords)).toEqual(['No date recorded', 'No date recorded']);
  });
});

describe('latestDateInWords', () => {
  it('says so of a note with a date and of one without', () => {
    expect(latestDateInWords('2026-06-08T00:00:00.000Z')).toBe('Latest note, June 8, 2026');
    expect(latestDateInWords(null)).toBe('Latest note, no date recorded');
  });
});

describe('minutesInWords', () => {
  it('has one minute, and several minutes', () => {
    expect([1, 2, 30].map(minutesInWords)).toEqual(['1 minute', '2 minutes', '30 minutes']);
  });
});

describe('numberWord', () => {
  it('uses words up to twelve, then figures', () => {
    expect([0, 1, 12, 13, 50].map(numberWord)).toEqual(['no', 'one', 'twelve', '13', '50']);
  });
});

describe('splitMatches', () => {
  it('finds every match in any letter case and keeps the original text', () => {
    expect(splitMatches('Agents and an agent', 'agent')).toEqual([
      { text: 'Agent', hit: true },
      { text: 's and an ', hit: false },
      { text: 'agent', hit: true },
    ]);
  });

  it('treats the term as plain text', () => {
    expect(splitMatches('Terminal or App? (2)', '? (')).toEqual([
      { text: 'Terminal or App', hit: false },
      { text: '? (', hit: true },
      { text: '2)', hit: false },
    ]);
  });

  it('marks nothing without a match or a term', () => {
    expect(splitMatches('Title', 'x')).toEqual([{ text: 'Title', hit: false }]);
    expect(splitMatches('Title', '')).toEqual([{ text: 'Title', hit: false }]);
  });
});

it.each([
  [[], ''],
  [['A'], 'A'],
  [['A', 'B'], 'A and B'],
  [['A', 'B', 'C'], 'A, B and C'],
])('lists %j in words', (items, words) => {
  expect(listInWords(items)).toBe(words);
});
