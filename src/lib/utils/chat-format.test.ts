import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatChatLimitMessage, isSafeNoteSlug, placeInNote, sectionName } from './chat-format';

describe('a place in a note', () => {
  it('is its section, or the text before the first heading', () => {
    const section = { id: 'section-why', title: 'Why' };
    expect([placeInNote('docs', section), sectionName(section)]).toEqual(['/notes/docs#section-why', 'Why']);
    expect([placeInNote('docs', null), sectionName(null)]).toEqual(['/notes/docs#opening', 'Opening']);
    expect(sectionName({ id: 'section', title: '' })).toBe('Opening'); // a link needs words
  });
});

describe('isSafeNoteSlug', () => {
  it('accepts lowercase slug with hyphens', () => {
    expect(isSafeNoteSlug('rag-pipeline')).toBe(true);
  });

  it('accepts slug starting with a digit', () => {
    expect(isSafeNoteSlug('2024-recap')).toBe(true);
  });

  it('accepts single-word lowercase slug', () => {
    expect(isSafeNoteSlug('embeddings')).toBe(true);
  });

  it('rejects slug with uppercase letters', () => {
    expect(isSafeNoteSlug('RAG-Pipeline')).toBe(false);
  });

  it('rejects slug with spaces', () => {
    expect(isSafeNoteSlug('rag pipeline')).toBe(false);
  });

  it('rejects slug with special characters', () => {
    expect(isSafeNoteSlug('bad_slug!')).toBe(false);
  });

  it('rejects empty string', () => {
    expect(isSafeNoteSlug('')).toBe(false);
  });

  it('rejects slug starting with a hyphen', () => {
    expect(isSafeNoteSlug('-bad-start')).toBe(false);
  });
});

describe('formatChatLimitMessage', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** The message as seen in `timeZone`, with the browser's narrow space before AM/PM made plain. */
  function messageIn(timeZone: string, resetAt: unknown, now = '2026-12-22T15:00:00.000Z') {
    vi.stubEnv('TZ', timeZone);
    return formatChatLimitMessage({ limit: 50, resetAt }, new Date(now)).replace(/\u202f/g, ' ');
  }

  it("shows one reset time in each visitor's own day and time", () => {
    const resetAt = '2026-12-23T02:15:00.000Z';
    expect(messageIn('America/New_York', resetAt)).toBe(
      "You've used today's 50 messages. You can send more today at 9:15 PM.",
    );
    expect(messageIn('Asia/Tokyo', resetAt)).toBe(
      "You've used today's 50 messages. You can send more today at 11:15 AM.",
    );
    expect(messageIn('Europe/Berlin', resetAt)).toBe(
      "You've used today's 50 messages. You can send more tomorrow at 3:15 AM.",
    );
  });

  it('says tomorrow across the end of a year and a clock change', () => {
    expect(messageIn('UTC', '2027-01-01T09:00:00.000Z', '2026-12-31T10:00:00.000Z')).toContain(
      'tomorrow at 9:00 AM',
    );
    // New York clocks go back an hour on 2026-11-01.
    expect(
      messageIn('America/New_York', '2026-11-02T04:30:00.000Z', '2026-11-01T04:30:00.000Z'),
    ).toContain('today at 11:30 PM');
  });

  it('gives the date when a longer window is configured', () => {
    expect(messageIn('UTC', '2026-12-28T09:00:00.000Z')).toContain('on December 28 at 9:00 AM');
  });

  it('rounds up to the next minute', () => {
    expect(messageIn('UTC', '2026-12-22T16:00:01.000Z')).toContain('today at 4:01 PM');
  });

  it('gives a general message when the reset time is missing, invalid or past', () => {
    for (const resetAt of [undefined, null, 'soon', '', 1782000000000, '2026-12-22T14:00:00.000Z']) {
      expect(messageIn('UTC', resetAt)).toBe(
        "You've used today's 50 messages. You can send more within 24 hours.",
      );
    }
  });

  it('copes with a body it cannot read', () => {
    for (const body of [null, 'Too many requests', {}, { limit: '50' }]) {
      expect(formatChatLimitMessage(body)).toBe(
        "You've used today's messages. You can send more within 24 hours.",
      );
    }
  });
});
