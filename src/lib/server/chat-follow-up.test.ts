import { describe, expect, it } from 'vitest';
import type { UsedNote } from '$lib/utils/chat-components';
import type { SavedChatMessage } from './db/chat-messages';
import { readQuestion, recentExchanges, toEarlierTurns } from './chat-follow-up';

const SOURCES = [{ slug: 'note-a', title: 'Note A', category: null, publishedAt: null, minutes: 1, quote: null }];

function message(
  role: 'user' | 'assistant',
  content: string,
  sources = SOURCES,
  used: UsedNote[] = [],
): SavedChatMessage {
  const extras =
    role === 'assistant' && sources.length > 0
      ? { sources, used, component: null, suggestions: [] }
      : null;
  return { role, content, extras, noteSlug: null, createdAt: new Date() };
}

/** Saved messages for these question lengths, each with an answer of the given length. */
function conversation(...lengths: [question: number, answer: number][]): SavedChatMessage[] {
  return lengths.flatMap(([question, answer], i) => [
    message('user', `${i}`.padEnd(question, 'q')),
    message('assistant', `${i}`.padEnd(answer, 'a')),
  ]);
}

describe('recentExchanges', () => {
  it('keeps the last 8 messages, in order, with the notes each answer used', () => {
    const exchanges = recentExchanges(conversation([5, 5], [5, 5], [5, 5], [5, 5], [5, 5], [5, 5]));

    expect(exchanges.map((e) => e.question[0])).toEqual(['2', '3', '4', '5']);
    expect(exchanges[3]).toEqual({ question: '5qqqq', answer: '5aaaa', notes: SOURCES });
    expect(toEarlierTurns(exchanges).map((turn) => turn.role)).toEqual(
      ['user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant'],
    );
  });

  it('remembers the page of an answer from the portfolio or a reply that led there, but not a link under one from notes', () => {
    const link = { label: 'BFR', url: 'https://adenguo.com/bfr' };
    const answered = (isSource: boolean, sources: typeof SOURCES = []): SavedChatMessage => ({
      ...message('assistant', 'Yes.'),
      extras: { sources, used: [], component: null, suggestions: [], portfolio: { ...link, isSource } },
    });
    const exchanges = recentExchanges([
      ...[message('user', 'A'), answered(true)],
      ...[message('user', 'B'), answered(false, SOURCES)],
      ...[message('user', 'Can I see your portfolio?'), answered(false)],
    ]);
    expect(exchanges.map(({ portfolioUrl }) => portfolioUrl)).toEqual([link.url, undefined, link.url]);
  });

  it('takes an answer the guide on the portfolio gave for one from there', () => {
    const answered = { ...message('assistant', 'A terminal.'), extras: { action: null, links: [] } };
    expect(recentExchanges([message('user', 'What is Cloo?'), answered])).toEqual([
      { question: 'What is Cloo?', answer: 'A terminal.', notes: [], portfolioUrl: 'https://adenguo.com/' },
    ]);
  });

  it('cuts each earlier answer to 800 characters and leaves shorter ones alone', () => {
    const [long, exact] = recentExchanges(conversation([5, 5000], [5, 800]));

    expect(long.answer).toHaveLength(800);
    expect(long.answer.endsWith('…')).toBe(true);
    expect(exact.answer).toBe('1'.padEnd(800, 'a'));
  });

  it('never cuts an emoji in half', () => {
    const answer = `${'a'.repeat(798)}😀 and more`;
    const [exchange] = recentExchanges([message('user', 'Hi'), message('assistant', answer)]);

    expect(exchange.answer).toBe(`${'a'.repeat(798)}…`);
  });

  it.each([
    ['exactly 6,000 characters', [[1200, 800], [1200, 800], [1200, 800]] as [number, number][], 3],
    ['one character more', [[1201, 800], [1200, 800], [1200, 800]] as [number, number][], 2],
    ['the longest messages allowed', [[2000, 9000], [2000, 9000], [2000, 9000], [2000, 9000]] as [number, number][], 2],
  ])('drops the oldest whole exchanges past the limit: %s', (_name, lengths, kept) => {
    const exchanges = recentExchanges(conversation(...lengths));
    const turns = toEarlierTurns(exchanges);

    expect(exchanges).toHaveLength(kept);
    expect(turns.reduce((sum, turn) => sum + turn.content.length, 0)).toBeLessThanOrEqual(6000);
    expect(turns[0].role).toBe('user');
    expect(exchanges[kept - 1].question[0]).toBe(`${lengths.length - 1}`);
  });

  it('starts with a visitor message even if half an exchange is missing', () => {
    const [q1, a1, q2, a2] = conversation([5, 5], [5, 5]);

    for (const saved of [[a1, q2, a2], [q1, q2, a2], [a1, a1, q2, a2], [q2, a2, q1]]) {
      const turns = toEarlierTurns(recentExchanges(saved));
      expect(turns.map((turn) => turn.content)).toEqual([q2.content, a2.content]);
    }
    expect(recentExchanges([])).toEqual([]);
    expect(recentExchanges([a1])).toEqual([]);
  });

  it('leaves out blank questions, and gives no notes for an answer without sources', () => {
    const exchanges = recentExchanges([
      message('user', ' \n'), message('assistant', 'No note on that.'),
      message('user', 'Hello'), message('assistant', 'Hey.', []),
    ]);

    expect(exchanges).toEqual([{ question: 'Hello', answer: 'Hey.', notes: [] }]);
  });

  it('gives the notes an answer used, or the ones found for it when that is not known', () => {
    const used = [
      { slug: 'note-b', title: 'Note B', category: null, publishedAt: null, minutes: 1, section: null },
    ];
    const exchanges = recentExchanges([
      message('user', 'One?'), message('assistant', 'One.', SOURCES, used),
      message('user', 'Two?'), message('assistant', 'Two.', SOURCES),
    ]);

    expect(exchanges.map(({ notes }) => notes)).toEqual([used, SOURCES]);
  });
});

describe('readQuestion', () => {
  it.each([
    'what about the second one?', 'tell me more', 'Why?', "What's it about?", 'Can you give an example?',
    "I don't know what you mean", 'yes please', '...',
  ])('finds nothing to search for in %j', (question) => {
    expect(readQuestion(question, true).hasTopic).toBe(false);
  });

  it.each([
    'What about MCP?', 'And security?', 'AI?', 'Does it scale?', '¿Y la seguridad?', 'What about 2024?',
  ])('finds something to search for in %j', (question) => {
    expect(readQuestion(question, true).hasTopic).toBe(true);
  });

  it.each([
    ['Does that work for a small team?', true],
    ['How much would it cost to run?', true],
    ['How is the second option secured?', true],
    ['Does this scale to a large repository?', true],
    ['What inspired this site?', false],
    ['What do you think about infinite context windows?', false],
    ['Do you prefer the terminal or an app?', false],
  ])('%j refers back: %s', (question, refersBack) => {
    expect(readQuestion(question, true).refersBack).toBe(refersBack);
  });

  it.each([
    // [question, with no conversation yet, during a conversation]
    ['What is this note about?', true, true],
    ['What does this post say about security?', true, true],
    ['Summarise this', true, true],
    ["What's the article about?", true, true],
    ['Tell me more', true, false],
    ['What about the first note?', true, false],
    ['What inspired this site?', false, false],
    ['How do agents use documentation?', false, false],
  ])('%j is about the open note: %s at first, %s later', (question, atFirst, later) => {
    expect(readQuestion(question, false).asksAboutOpenNote).toBe(atFirst);
    expect(readQuestion(question, true).asksAboutOpenNote).toBe(later);
  });

  it.each([
    // [asks what to read next, close to it but asks something else]
    ['What should I read after this one?', 'What should I read after this step fails?'],
    ['Which note should I read next?', 'Which note should an agent read next?'],
    ['OK, what can I read next, please?', 'What should I read next about documentation?'],
    ['What do I read after this?', 'What did you read after this?'],
    ['What else should I read after this note?', 'What else should I know after this note?'],
    ['What would you recommend I read next?', 'What would you recommend next?'],
    ['What do you suggest reading after that?', 'What do you suggest doing after that?'],
    ["What's next to read?", "What's next for agents?"],
    ['What to read next', 'What does a worker read next?'],
    ['Where should I go from here?', 'Where do agents go from here?'],
    ['Where do I go next?', 'Where do I start?'],
    ['So what should I read next?', 'My agent asks "what should I read next?"'],
  ])('%j asks what to read next, and %j does not', (asks, doesNot) => {
    for (const hasPrevious of [true, false]) {
      expect(readQuestion(asks, hasPrevious).asksWhatToReadNext).toBe(true);
      expect(readQuestion(doesNot, hasPrevious).asksWhatToReadNext).toBe(false);
    }
  });
});
