import { describe, expect, it, vi } from 'vitest';
import type { AnswerExtras, FoundNote } from './chat-components';
import { withHandoffCode } from './portfolio-link';
import { readChatStream, readExtras, readFoundNotes, type ChatEvent } from './chat-stream';

const NOTE = {
  slug: 'docs',
  title: 'Docs — “für alle” 🚀',
  category: 'process',
  publishedAt: '2026-06-08T00:00:00.000Z',
  minutes: 4,
};
const FOUND: FoundNote = { ...NOTE, quote: { text: 'Plain text.', section: { id: 'section-a', title: 'A' } } };
const EXTRAS: AnswerExtras = {
  used: [{ ...NOTE, section: null }],
  component: { use: 'passage', note: NOTE, quote: { text: 'Plain text.', section: null }, before: [], after: [] },
  suggestions: ['What next?'],
};
const text = (content: string) => ({ choices: [{ delta: { content }, finish_reason: null, index: 0 }] });

/** A reply as the server sends it, in chunks of `size` bytes. */
function reply(events: unknown[], size = Infinity): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(
    events.map((event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`).join(''),
  );
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
}

async function readAll(body: ReadableStream<Uint8Array>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of readChatStream(body)) events.push(event);
  return events;
}

describe('readChatStream', () => {
  it.each([1, 2, 7, 64, Infinity])('reads a whole answer that arrives in pieces of %d bytes', async (size) => {
    const events = [{ sources: [FOUND] }, text('Für '), text('dich 🚀'), EXTRAS, '[DONE]'];

    expect(await readAll(reply(events, size))).toEqual([
      { type: 'sources', notes: [FOUND] },
      { type: 'text', text: 'Für ' },
      { type: 'text', text: 'dich 🚀' },
      { type: 'extras', extras: EXTRAS },
      { type: 'end' },
    ]);
  });

  it('tells an answer that failed from one that just stopped', async () => {
    const failure = { error: { message: 'The model did not answer' } };
    expect(await readAll(reply([{ sources: [FOUND] }, failure]))).toEqual([
      { type: 'sources', notes: [FOUND] },
      { type: 'error' },
    ]);
    expect(await readAll(reply([text('They')]))).toEqual([{ type: 'text', text: 'They' }]);
  });

  it('skips what it does not know', async () => {
    const events = ['{half', 'null', '7', '"text"', '[]', {}, { choices: [] }, { choices: [null] }, text(''), { later: 1 }];
    expect(await readAll(reply(events))).toEqual([]);
  });

  it('reads the last event when the connection closes right after it', async () => {
    const body = new Response(`: a comment\r\n\r\ndata: ${JSON.stringify(text('Hi'))}\r\n\r\ndata: [DONE]`).body!;
    expect(await readAll(body)).toEqual([{ type: 'text', text: 'Hi' }, { type: 'end' }]);
  });

  it('tells the server when nobody reads on', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(text('Hi'))}\n\n`)),
      cancel,
    });
    const reading = readChatStream(body);
    await reading.next();
    await reading.return(undefined);
    expect(cancel).toHaveBeenCalled();
  });
});

describe('what an answer comes with', () => {
  it('drops notes that cannot be linked to, and fields that make no sense', () => {
    const bad = [null, 'docs', {}, { ...NOTE, slug: '../admin' }, { ...NOTE, slug: 'a"b' }, { ...NOTE, title: '' }];
    expect(readFoundNotes([...bad, FOUND, { ...FOUND, category: 3, publishedAt: 4, minutes: 'x', quote: 'x' }])).toEqual([
      FOUND,
      { slug: 'docs', title: NOTE.title, category: null, publishedAt: null, minutes: 1, quote: null },
    ]);
  });

  it('reads a conversation saved before notes had a quote or a section', () => {
    const old = { ...NOTE, minutes: undefined };
    expect(readFoundNotes([{ slug: 'docs', title: 'Docs', snippet: 'Plain text.' }])).toEqual([
      { slug: 'docs', title: 'Docs', category: null, publishedAt: null, minutes: 1, quote: null },
    ]);
    expect(readExtras({ sources: [], used: [old], component: null, suggestions: [] })).toEqual({
      used: [{ ...NOTE, minutes: 1, section: null }],
      component: null,
      suggestions: [],
    });
  });

  it('is null for anything else, and drops a component or suggestion that is not one', () => {
    for (const value of [null, undefined, 'x', {}, { used: 'x' }]) expect(readExtras(value)).toBeNull();
    expect(readExtras({ used: [], component: 'x', suggestions: ['', 3, 'Why?'] })).toEqual({
      used: [],
      component: null,
      suggestions: ['Why?'],
    });
  });
});

describe('the link to the portfolio', () => {
  const LINK = { label: 'BFR', url: 'https://adenguo.com/bfr', isSource: true };
  const read = (portfolio: unknown) =>
    readExtras({ used: [], component: null, suggestions: [], portfolio })?.portfolio;

  it('is read, and an answer without one has none', () => {
    expect(read(LINK)).toEqual(LINK);
    expect(read({ ...LINK, isSource: 'yes' })).toEqual({ ...LINK, isSource: false });
    const itself = { url: 'https://adenguo.com/', isSource: false };
    expect(read(itself)).toEqual(itself);
    expect(read({ ...LINK, label: 5 })).toBeUndefined();
    expect(readExtras({ used: [], component: null, suggestions: [] })).not.toHaveProperty('portfolio');
  });

  it.each([
    'https://adenguo.com.evil.example/bfr',
    'https://adenguo.com@evil.example/bfr',
    'http://adenguo.com/bfr',
    'https://user:pass@adenguo.com/bfr',
    'https://adenguo.com/bfr?handoff=x',
    'https://adenguo.com/bfr#handoff=x',
    'javascript:alert(1)',
    '//adenguo.com/bfr',
    '',
    3,
  ])('is dropped with the address %j', (url) => {
    expect(read({ ...LINK, url })).toBeUndefined();
    expect(read({ ...LINK, label: '' })).toBeUndefined();
  });

  it('goes to localhost only from localhost', () => {
    const local = { ...LINK, url: 'http://localhost:4321/bfr' };
    expect(read(local)).toBeUndefined();
    vi.stubGlobal('location', { hostname: 'glassatlas.dev' });
    expect(read(local)).toBeUndefined();
    vi.stubGlobal('location', { hostname: 'localhost' });
    expect(read(local)).toEqual(local);
    vi.unstubAllGlobals();
  });

  it('keeps its page when it gets a code', () => {
    expect(withHandoffCode(LINK.url, 'a-B_9')).toBe('https://adenguo.com/bfr#handoff=a-B_9');
  });
});

it('reads an answer the guide on the portfolio gave, without what it did there', () => {
  const links = [
    { label: 'Cloo on GitHub', url: 'https://github.com/x/cloo' },
    { label: 'Email', url: 'mailto:me@example.com' },
    { label: 'The Inspiration', url: 'https://glassatlas.dev/notes/the-inspiration' },
  ];
  const itself = ['https://glassatlas.dev', 'https://glassatlas.dev/'].map((url) => ({ label: 'Glass Atlas', url }));
  const unusable = [
    { label: 'x', url: 'javascript:alert(1)' },
    { label: '', url: 'https://x.example' },
    ...itself,
    null,
    'x',
  ];
  expect(readExtras({ action: { type: 'open', app: 'cloo' }, links: [...links, ...unusable] })).toEqual({
    used: [],
    component: null,
    suggestions: [],
    portfolio: { url: 'https://adenguo.com/', isSource: true },
    links,
  });
});

describe('the component of an answer', () => {
  const OTHER = { ...NOTE, slug: 'loop', title: 'The Loop' };
  const QUOTE = { text: 'Plain text.', section: { id: 'section-why', title: 'Why' } };
  const POINT = { about: 'Cost', quotes: [QUOTE, { text: 'Yes.', section: null }] };
  const STOP = { note: NOTE, why: 'Start here.', linkWords: null };
  const NEXT = { note: OTHER, why: 'Then this.', linkWords: 'the loop' };
  const compare = (fields = {}) => ({ use: 'compare', notes: [NOTE, OTHER], points: [POINT], ...fields });
  const path = (...stops: unknown[]) => ({ use: 'path', stops });
  const passage = (fields = {}) => ({ use: 'passage', note: NOTE, quote: QUOTE, before: [], after: ['More.'], ...fields });
  const dated = (slug: string, publishedAt: string | null) => ({ note: { ...NOTE, slug, publishedAt }, quote: QUOTE });
  const [may, june, never] = [dated('may', '2026-05-04T00:00:00Z'), dated('june', '2026-06-08T00:00:00Z'), dated('never', null)];
  const timeline = (...stops: unknown[]) => ({ use: 'timeline', stops });
  const steps = (...parts: unknown[]) => ({ use: 'steps', note: NOTE, section: null, parts });
  const part = (count: number, intro: unknown = null) => ({ intro, steps: Array(count).fill('Do it.') });
  const LINK = { sourceSlug: NOTE.slug, targetSlug: 'loop', words: 'the loop', sentence: 'See the loop.', wordsStart: 4, section: null };
  const map = (connections: unknown, ...notes: unknown[]) => ({ use: 'map', notes: [NOTE, OTHER, ...notes], connections });
  const read = (component: unknown) => readExtras({ used: [], component, suggestions: [] })?.component;
  const third = { ...STOP, note: { ...NOTE, slug: 'c' } };
  const fourth = { ...STOP, note: { ...NOTE, slug: 'd' } };

  it.each([
    ['the smallest comparison', compare()],
    ['the largest comparison', compare({ points: [POINT, POINT, POINT] })],
    ['the shortest path', path(STOP, NEXT)],
    ['the longest path', path(STOP, NEXT, third, fourth)],
    ['a passage', passage()],
    ['a passage with nothing around it', passage({ after: [] })],
    ['a timeline', timeline(may, june, never)],
    ['a timeline of one day, with a note that says nothing', timeline(may, { ...dated('b', may.note.publishedAt), quote: null }, dated('c', may.note.publishedAt))],
    ['the longest timeline', timeline(may, june, ...['c', 'd', 'e', 'f', 'g'].map((slug) => dated(slug, null)))],
    ['two steps', steps(part(2))],
    ['twenty steps in two parts', steps(part(5, 'It can:'), part(15, 'It would continue:'))],
    ['a map of two notes that link both ways', map([LINK, { ...LINK, sourceSlug: 'loop', targetSlug: NOTE.slug }])],
    ['a map of five notes without links', map([], third.note, fourth.note, { ...NOTE, slug: 'e' })],
  ])('is read whole: %s', (_name, component) => {
    expect(read(component)).toEqual(component);
  });

  it('takes nothing along that it does not know', () => {
    expect(read({ ...compare({ later: 1 }), notes: [{ ...NOTE, html: '<b>' }, OTHER] })).toEqual(compare());
  });

  it.each([
    ['a kind it cannot draw', { use: 'hologram' }],
    ['a built-in name', { use: 'constructor' }],
    ['no kind', { notes: [NOTE, OTHER] }],
    ['one note to compare', compare({ notes: [NOTE] })],
    ['a note compared with itself', compare({ notes: [NOTE, NOTE] })],
    ['a note that cannot be linked to', compare({ notes: [NOTE, { ...OTHER, slug: '../admin' }] })],
    ['no points', compare({ points: [] })],
    ['four points', compare({ points: [POINT, POINT, POINT, POINT] })],
    ['a point without a name', compare({ points: [{ ...POINT, about: ' ' }] })],
    ['a point with one quote', compare({ points: [POINT, { ...POINT, quotes: [QUOTE] }] })],
    ['a point with half a quote', compare({ points: [{ ...POINT, quotes: [QUOTE, { text: '' }] }] })],
    ['a path of one', path(STOP)],
    ['a path of five', path(STOP, NEXT, third, fourth, { ...STOP, note: { ...NOTE, slug: 'e' } })],
    ['a path with a note twice', path(STOP, STOP)],
    ['a stop without a reason', path(STOP, { ...NEXT, why: undefined })],
    ['a stop without a reading time', path(STOP, { ...NEXT, note: { ...OTHER, minutes: undefined } })],
    ['a stop with an endless reading time', path(STOP, { ...NEXT, note: { ...OTHER, minutes: Infinity } })],
    ['link words that are not words', path(STOP, { ...NEXT, linkWords: 3 })],
    ['a missing stop', path(STOP, null)],
    ['a passage without a quote', passage({ quote: null })],
    ['a passage without a note', passage({ note: undefined })],
    ['a passage with odd surroundings', passage({ before: [{}] })],
    ['a passage without surroundings', passage({ after: undefined })],
    ['a timeline of two', timeline(may, june)],
    ['a timeline of eight', timeline(may, june, ...['c', 'd', 'e', 'f', 'g', 'h'].map((slug) => dated(slug, null)))],
    ['a timeline with one date', timeline(may, never, dated('c', null))],
    ['a timeline out of order', timeline(june, may, never)],
    ['a timeline with the undated note first', timeline(never, may, june)],
    ['a date that is not one', timeline(may, june, dated('c', 'soon'))],
    ['a first date that is not one', timeline(dated('c', 'soon'), may, june)],
    ['a timeline with a note twice', timeline(may, may, june)],
    ['a timeline with half a quote', timeline(may, june, { ...never, quote: { text: '' } })],
    ['a timeline without a quote or its absence', timeline(may, june, { note: never.note })],
    ['one step', steps(part(1))],
    ['twenty-one steps', steps(part(10), part(11))],
    ['no parts', steps()],
    ['an empty part', steps(part(3), part(0))],
    ['an empty step', steps({ intro: null, steps: ['Do it.', ' '] })],
    ['an intro that is not text', steps(part(3, 7))],
    ['steps from no note', { ...steps(part(3)), note: null }],
    ['a map of one note', { ...map([]), notes: [NOTE] }],
    ['a map of six notes', map([], ...['c', 'd', 'e', 'f'].map((slug) => ({ ...NOTE, slug })))],
    ['a map with a note twice', map([], NOTE)],
    ['a map without connections', map(undefined)],
    ['a link to a note that is not on the map', map([{ ...LINK, targetSlug: 'elsewhere' }])],
    ['a link from a note that is not on the map', map([{ ...LINK, sourceSlug: 'elsewhere' }])],
    ['a note that links to itself', map([{ ...LINK, targetSlug: NOTE.slug }])],
    ['the same link twice', map([LINK, LINK])],
    ['a link without words', map([{ ...LINK, words: '' }])],
    ['link words that are not in the sentence', map([{ ...LINK, words: 'a loop' }])],
    ['link words somewhere else in the sentence', map([{ ...LINK, wordsStart: 3 }])],
    ['link words before the sentence', map([{ ...LINK, sentence: 'the loop works.', wordsStart: -9 }])],
    ['no place for the link words', map([{ ...LINK, sentence: 'the loop works.', wordsStart: null }])],
  ])('is left out whole when it has %s, and the rest of the answer stays', (_name, component) => {
    expect(readExtras({ used: [NOTE], component, suggestions: ['Why?'] })).toEqual({
      used: [{ ...NOTE, section: null }],
      component: null,
      suggestions: ['Why?'],
    });
  });
});
