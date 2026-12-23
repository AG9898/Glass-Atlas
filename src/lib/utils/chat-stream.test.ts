import { describe, expect, it, vi } from 'vitest';
import type { AnswerExtras, FoundNote } from './chat-components';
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
