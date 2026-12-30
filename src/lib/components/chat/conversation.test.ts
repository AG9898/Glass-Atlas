import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Conversation, isRunning } from './conversation.svelte';

const NOTE = { slug: 'docs', title: 'Docs', category: null, publishedAt: null, minutes: 1 };
const SOURCES = { sources: [{ ...NOTE, quote: { text: 'Plain text.', section: null } }] };
const EXTRAS = { used: [{ ...NOTE, section: null }], component: null, suggestions: ['What next?'] };
const FAILURE = { error: { message: 'The model did not answer' } };
const text = (content: string) => ({ choices: [{ delta: { content } }] });
const DONE = '[DONE]';

/** The server: the test decides when each part of a reply arrives. */
function makeServer() {
  const questions: { message: string; noteSlug: string | null }[] = [];
  const replies: { send: (...events: unknown[]) => void; end: () => void; signal: AbortSignal }[] = [];
  let refusal: (() => Response) | undefined;
  let saved: () => Promise<Response> = async () => Response.json({ messages: [] });
  let remove: () => Promise<Response> = async () => new Response(null, { status: 204 });

  vi.stubGlobal('fetch', (_url: string, { method, body, signal }: RequestInit = {}): Promise<Response> => {
    if (method === 'DELETE') return remove();
    if (method !== 'POST') return saved();
    questions.push(JSON.parse(String(body)));
    if (refusal) return Promise.resolve(refusal());
    return new Promise((resolve) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          signal!.addEventListener('abort', () => controller.error(signal!.reason));
          replies.push({
            signal: signal!,
            send: (...events) => {
              for (const event of events) {
                const data = event === DONE ? event : JSON.stringify(event);
                controller.enqueue(new TextEncoder().encode(`data: ${data}\n\n`));
              }
            },
            end: () => controller.close(),
          });
        },
      });
      resolve(new Response(stream));
    });
  });
  return {
    questions,
    replies,
    refuse: (response?: () => Response) => (refusal = response),
    onLoad: (handler: typeof saved) => (saved = handler),
    onDelete: (handler: typeof remove) => (remove = handler),
  };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
/** The conversation as the visitor sees it. */
const view = ({ exchanges }: Conversation) => exchanges.map(({ question, state, text }) => [question, state, text]);
const saved = (...pairs: [string, string][]) => async () =>
  Response.json({
    messages: pairs.flatMap(([question, answer]) => [
      { role: 'user', content: question, noteSlug: null, extras: null },
      { role: 'assistant', content: answer, noteSlug: null, extras: { ...SOURCES, ...EXTRAS } },
    ]),
  });

let server: ReturnType<typeof makeServer>;
let chat: Conversation;
let listeners: Record<string, (event: unknown) => void>;
const setItem = vi.fn();
/** What the browser has stored, for all tabs. */
let stored: Record<string, string>;

beforeEach(() => {
  vi.useFakeTimers();
  listeners = {};
  vi.stubGlobal('addEventListener', (name: string, listener: (event: unknown) => void) => (listeners[name] = listener));
  stored = {};
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored[key] ?? null,
    setItem,
    removeItem: (key: string) => delete stored[key],
  });
  setItem.mockReset().mockImplementation((key: string, value: string) => (stored[key] = value));
  server = makeServer();
  chat = new Conversation();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('asking', () => {
  it('goes through the states, and says one thing when it starts and one when it is done', async () => {
    const said: string[] = [];
    const listen = () => {
      if (chat.announcement !== said[said.length - 1]) said.push(chat.announcement);
    };
    void chat.ask('  Why docs? ', 'docs');
    await settle();
    listen();
    expect(server.questions).toEqual([{ message: 'Why docs?', noteSlug: 'docs' }]);
    expect(view(chat)).toEqual([['Why docs?', 'waiting', '']]);

    const [reply] = server.replies;
    reply.send(SOURCES);
    await settle();
    listen();
    expect(chat.exchanges[0].sources).toEqual(SOURCES.sources);
    for (const part of ['Because ', 'they last.']) {
      reply.send(text(part));
      await settle();
      listen();
    }
    expect(view(chat)).toEqual([['Why docs?', 'writing', 'Because they last.']]);
    reply.send(EXTRAS, DONE);
    await settle();
    listen();
    reply.end();
    await settle();
    listen();

    expect(view(chat)).toEqual([['Why docs?', 'done', 'Because they last.']]);
    expect(chat.exchanges[0].extras).toEqual(EXTRAS);
    expect(said).toEqual(['Looking through the notes.', 'Answer ready. From Docs.']);
  });

  it('says so when an answer takes long, but only while there is no text', async () => {
    void chat.ask('Slow?');
    await vi.advanceTimersByTimeAsync(3000);
    expect(chat.exchanges[0].state).toBe('waiting-long');
    server.replies[0].send(text('Yes.'), DONE);
    await settle();
    void chat.ask('Quick?');
    server.replies[0].end();
    await settle();
    server.replies[1].send(text('Yes'));
    await vi.advanceTimersByTimeAsync(3000);
    expect(view(chat)).toEqual([
      ['Slow?', 'done', 'Yes.'],
      ['Quick?', 'writing', 'Yes'],
    ]);
  });

  it('sends nothing for an empty question', async () => {
    await chat.ask('  \n');
    expect(chat.exchanges).toEqual([]);
    expect(server.questions).toEqual([]);
  });

  it('sends a follow-up only once the answer before it is saved', async () => {
    void chat.ask('One?');
    await settle();
    server.replies[0].send(text('One.'), DONE);
    await settle();
    void chat.ask('Two?');
    await settle();
    expect(chat.exchanges[1].state).toBe('waiting');
    expect(server.questions).toHaveLength(1);

    server.replies[0].end();
    await settle();
    expect(server.questions).toHaveLength(2);
  });
});

describe('when there is no answer', () => {
  it.each([
    ['no-answer', [SOURCES, FAILURE], 'The model didn’t answer.'],
    ['no-answer', [SOURCES, DONE], 'The model didn’t answer.'],
    ['no-answer', [], 'The model didn’t answer.'],
    ['cut-short', [SOURCES, text('They'), FAILURE], 'The answer was cut short.'],
    ['cut-short', [SOURCES, text('They')], 'The answer was cut short.'],
  ])('ends as %s after %j', async (state, events, said) => {
    void chat.ask('Why?');
    await settle();
    server.replies[0].send(...events);
    server.replies[0].end();
    await settle();

    expect(chat.exchanges[0].state).toBe(state);
    expect(chat.announcement).toBe(said);
  });

  it('knows a search that is down from a site that cannot be reached', async () => {
    server.refuse(() => Response.json({ error: 'Retrieval failed' }, { status: 503 }));
    await chat.ask('Why?');
    expect(chat.exchanges[0].state).toBe('search-down');

    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')));
    await chat.retry(chat.exchanges[0]);
    expect(view(chat)).toEqual([['Why?', 'unreachable', '']]);
  });

  it('puts the question back in the box when the limit is reached, and clears that when asked again', async () => {
    const resetAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    server.refuse(() => Response.json({ error: 'Rate limit exceeded', limit: 50, resetAt }, { status: 429 }));
    await chat.ask('Why?');

    expect(chat.exchanges).toEqual([]);
    expect(chat.draft).toBe('Why?');
    expect(chat.limit).toMatch(/^You've used today's 50 messages\. You can send more (today|tomorrow) at /);
    expect(chat.announcement).toBe(chat.limit);

    chat.draft = 'Something typed meanwhile';
    await chat.ask('Again?');
    expect(chat.draft).toBe('Something typed meanwhile');
    server.refuse();
    void chat.ask('And now?');
    await settle();
    expect(chat.limit).toBeNull();
  });

  it('asks again in the same place, and leaves out what got no text once there is a new question', async () => {
    void chat.ask('One?');
    await settle();
    server.replies[0].send(text('On'), FAILURE);
    server.replies[0].end();
    await settle();
    void chat.ask('Two?');
    await settle();
    server.replies[1].end();
    await settle();
    void chat.retry(chat.exchanges[1]);
    await settle();
    expect(server.questions.map(({ message }) => message)).toEqual(['One?', 'Two?', 'Two?']);
    server.replies[2].end();
    await settle();

    void chat.ask('Three?');
    expect(view(chat)).toEqual([
      ['One?', 'cut-short', 'On'],
      ['Three?', 'waiting', ''],
    ]);
  });
});

describe('stopping', () => {
  it('ends the request at once, keeps the text, and can go on', async () => {
    void chat.ask('Why?');
    await settle();
    const [reply] = server.replies;
    reply.send(SOURCES, text('They'));
    await settle();
    chat.stop();

    expect(reply.signal.aborted).toBe(true);
    await settle();
    expect(view(chat)).toEqual([['Why?', 'stopped', 'They']]);
    expect(chat.announcement).toBe('Stopped.');
    expect(chat.exchanges.some(isRunning)).toBe(false);

    void chat.ask('And?');
    await settle();
    server.replies[1].send(text('So.'), DONE);
    await settle();
    expect(view(chat)[1]).toEqual(['And?', 'done', 'So.']);
  });

  it('keeps the whole text next to how much was shown, and drops an answer of which nothing was', async () => {
    void chat.ask('Why?');
    await settle();
    server.replies[0].send(text('They last long.'));
    await settle();
    chat.exchanges[0].shown = 4;
    chat.stop();
    expect(chat.exchanges[0]).toMatchObject({ text: 'They last long.', shown: 4 });

    void chat.retry(chat.exchanges[0]);
    await settle();
    expect(chat.exchanges[0].shown).toBeUndefined();
    server.replies[1].send(text('Th'));
    await settle();
    chat.exchanges[0].shown = 0;
    chat.stop();
    expect(chat.exchanges[0]).toMatchObject({ state: 'stopped', text: '', shown: undefined });
  });

  it('happens by itself when there is another question, whose answer stays apart', async () => {
    void chat.ask('One?');
    await settle();
    server.replies[0].send(text('On'));
    await settle();
    void chat.ask('Two?');
    await settle();
    server.replies[1].send(text('Two.'), DONE);
    await settle();

    expect(server.replies[0].signal.aborted).toBe(true);
    expect(view(chat)).toEqual([
      ['One?', 'stopped', 'On'],
      ['Two?', 'done', 'Two.'],
    ]);
  });

  it('never sends a question that is stopped before it was sent', async () => {
    void chat.ask('One?');
    await settle();
    server.replies[0].send(text('One.'), DONE); // still being saved
    await settle();
    void chat.ask('Two?');
    chat.stop();
    server.replies[0].end();
    await settle();
    expect(server.questions).toHaveLength(1);
  });
});

describe('a saved conversation', () => {
  it('comes back once, in order, before anything asked meanwhile, and nothing twice', async () => {
    let load = () => {};
    server.onLoad(() => new Promise((resolve) => (load = () => void saved(['Old?', 'Old.'], ['New?', 'New.'])().then(resolve))));
    void chat.load();
    void chat.ask('New?');
    await settle();
    server.replies[0].send(text('New.'), DONE);
    await settle();
    load();
    await settle();
    void chat.load();
    await settle();

    expect(view(chat)).toEqual([
      ['Old?', 'done', 'Old.'],
      ['New?', 'done', 'New.'],
    ]);
    expect(new Set(chat.exchanges.map(({ id }) => id)).size).toBe(2);
    expect(chat.exchanges[0]).toMatchObject({ ...SOURCES, extras: EXTRAS });
    expect(chat.announcement).not.toContain('Old'); // it isn't news
  });

  it('keeps receiving an answer while the saved ones arrive', async () => {
    let load = () => {};
    server.onLoad(() => new Promise((resolve) => (load = () => void saved(['Old?', 'Old.'])().then(resolve))));
    void chat.load();
    void chat.ask('New?');
    await settle();
    server.replies[0].send(text('Ne'));
    await settle();
    load();
    await settle();
    server.replies[0].send(text('w.'), DONE);
    await settle();
    expect(view(chat)[1]).toEqual(['New?', 'done', 'New.']);
  });

  it.each([
    ['fails', async () => Response.json({ error: 'x' }, { status: 503 })],
    ['cannot be reached', async () => Promise.reject(new TypeError('Failed to fetch'))],
    ['makes no sense', async () => Response.json({ messages: [null, 3, { role: 'user' }, { role: 'assistant' }] })],
  ])('is left out quietly when it %s', async (_name, reply) => {
    server.onLoad(reply);
    await chat.load();
    expect(chat.exchanges).toEqual([]);
    expect(chat.announcement).toBe('');
  });

  it('is read again when the browser brings back a page it had put away', async () => {
    server.onLoad(saved(['Old?', 'Old.']));
    await chat.load();
    server.onLoad(saved());
    listeners.pageshow({ persisted: false });
    await settle();
    expect(chat.exchanges).toHaveLength(1);
    listeners.pageshow({ persisted: true });
    await settle();
    expect(chat.exchanges).toEqual([]);
  });
});

describe('knowing whether there is a saved conversation', () => {
  const sources = { sources: [], extras: null };
  const messages = [
    { role: 'user', content: 'Why docs?' },
    { role: 'assistant', content: 'They last.', ...sources },
  ];

  it('waits for the server, so that no example is shown to somebody who has one', async () => {
    let arrive!: (response: Response) => void;
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => (arrive = resolve)));
    const conversation = new Conversation();
    expect(conversation.isLoaded).toBe(false);
    const loading = conversation.load();
    expect(conversation.isLoaded).toBe(false);
    arrive(Response.json({ messages }));
    await loading;
    expect(conversation.isLoaded).toBe(true);
    expect(conversation.exchanges).toHaveLength(1);
  });

  it('is settled too when the server does not answer', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    const conversation = new Conversation();
    await conversation.load();
    expect(conversation.isLoaded).toBe(true);
  });
});

describe('deleting', () => {
  it('stops the answer, empties the conversation and tells the other tabs', async () => {
    void chat.ask('Why?');
    await settle();
    expect(await chat.delete()).toBe(true);

    expect(server.replies[0].signal.aborted).toBe(true);
    expect(chat.exchanges).toEqual([]);
    expect(setItem).toHaveBeenCalledWith('chat-deleted', expect.stringMatching(/^\d+$/));
  });

  it('changes nothing when it fails, and says so', async () => {
    server.onLoad(saved(['Old?', 'Old.']));
    await chat.load();
    server.onDelete(async () => Response.json({ error: 'x' }, { status: 503 }));

    expect(await chat.delete()).toBe(false);
    expect(chat.exchanges).toHaveLength(1);
    expect(setItem).not.toHaveBeenCalled();
    expect(chat.announcement).toContain('couldn’t be deleted');
  });

  it('is done before the next question is sent', async () => {
    let finish = () => {};
    server.onDelete(() => new Promise((resolve) => (finish = () => resolve(new Response(null, { status: 204 })))));
    void chat.delete();
    void chat.ask('New?');
    await settle();
    expect(server.questions).toEqual([]);
    finish();
    await settle();
    expect(server.questions).toHaveLength(1);
    expect(view(chat)).toEqual([['New?', 'waiting', '']]);
  });

  it('in another tab stops the answer here and empties this one', async () => {
    await chat.load();
    void chat.ask('Why?');
    await settle();
    listeners.storage({ key: 'theme' });
    expect(chat.exchanges).toHaveLength(1);
    listeners.storage({ key: 'chat-deleted' });

    expect(chat.exchanges).toEqual([]);
    expect(server.replies[0].signal.aborted).toBe(true);
  });
});

describe('notes ticked off in a reading path', () => {
  const stop = (slug: string) => ({ note: { ...NOTE, slug }, why: 'Read it.', linkWords: null });
  const PATH = { ...EXTRAS, component: { use: 'path', stops: [stop('docs'), stop('loop')] } };
  const savedPath = async () =>
    Response.json({
      messages: [
        { role: 'user', content: 'What first?', noteSlug: null, extras: null },
        { role: 'assistant', content: 'This.', noteSlug: null, extras: { ...SOURCES, ...PATH } },
      ],
    });
  const marks = (chat: Conversation) => ['docs', 'loop'].filter((slug) => chat.readMarks.has(slug));

  /** A conversation with a reading path, in which `docs` is ticked off. */
  beforeEach(async () => {
    server.onLoad(savedPath);
    await chat.load();
    chat.readMarks.set('docs', true);
  });
  const reload = async () => {
    const next = new Conversation();
    await next.load();
    return next;
  };

  it('are still there after a reload, and can be taken back', async () => {
    const next = await reload();
    expect(marks(next)).toEqual(['docs']);
    next.readMarks.set('docs', false);
    expect(marks(await reload())).toEqual([]);
    expect(stored).toEqual({});
  });

  it('keep nothing but which notes, and until when', () => {
    expect(Object.keys(stored)).toEqual(['chat-read']);
    expect(JSON.parse(stored['chat-read'])).toEqual({ until: Date.now() + 24 * 60 * 60 * 1000, slugs: ['docs'] });
  });

  it('go when the conversation is deleted, but not when that fails', async () => {
    server.onDelete(async () => new Response(null, { status: 503 }));
    await chat.delete();
    expect(marks(chat)).toEqual(['docs']);
    server.onDelete(async () => new Response(null, { status: 204 }));
    await chat.delete();
    expect(marks(chat)).toEqual([]);
    expect(stored['chat-read']).toBeUndefined();
  });

  it('go when the server no longer has a reading path with the note', async () => {
    server.onLoad(saved(['Old?', 'Old.']));
    expect(marks(await reload())).toEqual([]);
    expect(stored).toEqual({});
  });

  it('go in a tab the browser had put away, once it is back', async () => {
    server.onLoad(saved());
    listeners.pageshow({ persisted: true });
    await settle();
    expect(marks(chat)).toEqual([]);
  });

  it('stay when the conversation cannot be loaded, but never for longer than a day', async () => {
    server.onLoad(async () => new Response(null, { status: 503 }));
    expect(marks(await reload())).toEqual(['docs']);
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    expect(marks(await reload())).toEqual([]);
    expect(stored).toEqual({});
  });

  it('follow what another tab does', () => {
    stored['chat-read'] = JSON.stringify({ until: Date.now() + 1000, slugs: ['loop'] });
    listeners.storage({ key: 'chat-read' });
    expect(marks(chat)).toEqual(['loop']);
    delete stored['chat-read'];
    listeners.storage({ key: 'chat-read' });
    expect(marks(chat)).toEqual([]);
  });

  it.each(['{half', 'null', '7', '{"slugs":["docs"]}', '{"until":9e15,"slugs":"docs"}', '{"until":9e15,"slugs":[{},"../x"]}'])(
    'ignore what makes no sense: %s',
    async (value) => {
      stored['chat-read'] = value;
      expect(marks(await reload())).toEqual([]);
    },
  );

  it('last until the page is closed when nothing can be stored', async () => {
    const refuse = () => {
      throw new Error('denied');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, removeItem: refuse });
    const next = await reload();
    next.readMarks.set('docs', true);
    next.readMarks.set('loop', true);
    expect(marks(next)).toEqual(['docs', 'loop']);
  });
});

describe('the component of an answer', () => {
  const quote = { text: 'Yes.', section: null };
  const other = { ...NOTE, slug: 'loop', title: 'The Loop', minutes: 3 };
  it.each([
    [
      { use: 'compare', notes: [NOTE, other], points: ['Cost', 'Speed'].map((about) => ({ about, quotes: [quote, quote] })) },
      'Answer ready, with two notes compared on Cost and Speed. From Docs.',
    ],
    [
      { use: 'path', stops: [NOTE, other].map((note) => ({ note, why: 'Read it.', linkWords: null })) },
      'Answer ready, with a reading path of two notes, 4 minutes in all. From Docs.',
    ],
    [{ use: 'passage', note: other, quote, before: [], after: [] }, 'Answer ready, with a passage from The Loop. From Docs.'],
    [
      { use: 'timeline', stops: ['a', 'b', 'c'].map((slug) => ({ note: { ...NOTE, slug, publishedAt: '2026-06-08' }, quote })) },
      'Answer ready, with a timeline of three notes. From Docs.',
    ],
    [
      { use: 'steps', note: other, section: null, parts: [{ intro: null, steps: ['One.', 'Two.'] }, { intro: 'Then:', steps: ['Three.'] }] },
      'Answer ready, with three steps from The Loop. From Docs.',
    ],
    [{ use: 'map', notes: [NOTE, other], connections: [] }, 'Answer ready, with a map of two notes. From Docs.'],
    [{ use: 'hologram' }, 'Answer ready. From Docs.'],
  ])('is announced with the answer: %j', async (component, said) => {
    void chat.ask('Why?');
    await settle();
    server.replies[0].send(text('So.'), { ...EXTRAS, component }, DONE);
    await settle();
    expect(chat.announcement).toBe(said);
  });

  it('keeps what was chosen in it, and which answer was brought back, until there is a new question', async () => {
    server.onLoad(saved(['One?', 'One.'], ['Two?', 'Two.']));
    await chat.load();
    chat.choose(chat.exchanges[0], 2);
    chat.pickedId = chat.exchanges[0].id;
    await chat.load(); // as when the visitor comes back from a note
    expect(chat.exchanges[0].choice).toBe(2);
    expect(chat.pickedId).toBe(chat.exchanges[0].id);
    void chat.ask('Three?');
    expect(chat.pickedId).toBeUndefined();
  });
});

describe('going on at the portfolio', () => {
  /** Answers POST /api/chat/handoff with `reply`, and everything else as before. */
  function onHandoff(reply: (signal: AbortSignal) => Promise<Response>) {
    const others = fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
    const requested = vi.fn(reply);
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url === '/api/chat/handoff' && init?.method === 'POST' ? requested(init.signal!) : others(url, init),
    );
    return requested;
  }

  it('gets a code, once the last answer is saved', async () => {
    const requested = onHandoff(async () => Response.json({ code: 'abc' }));
    void chat.ask('Tell me about BFR');
    await settle();
    server.replies[0].send(text('I built it.'), EXTRAS, DONE);
    await settle();
    const code = chat.makeHandoffCode();
    await settle();
    expect(requested).not.toHaveBeenCalled(); // the stream stays open until the answer is saved
    server.replies[0].end();
    expect(await code).toBe('abc');
  });

  it('does not wait for an answer that is still being written', async () => {
    onHandoff(async () => Response.json({ code: 'abc' }));
    void chat.ask('Another question');
    await settle();
    expect(await chat.makeHandoffCode()).toBe('abc');
  });

  it('gives up after two seconds, and cancels the request', async () => {
    let signal: AbortSignal | undefined;
    onHandoff((given) => {
      signal = given;
      return new Promise(() => {});
    });
    const settled = vi.fn();
    void chat.makeHandoffCode().then(settled);
    await vi.advanceTimersByTimeAsync(1999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith(null);
    expect(signal!.aborted).toBe(true);
  });

  it.each([
    ['there is no conversation', async () => Response.json({ error: 'None', code: 'x' }, { status: 409 })],
    ['the request fails', async () => Promise.reject(new TypeError('offline'))],
    ['the reply has no code', async () => Response.json({ code: 5 })],
    ['the reply is not JSON', async () => new Response('<html>')],
  ])('goes on without a code when %s', async (_, reply) => {
    onHandoff(reply);
    expect(await chat.makeHandoffCode()).toBeNull();
  });

  it('says that an answer came from the portfolio, and keeps its link after a reload', async () => {
    const extras = {
      used: [],
      component: null,
      suggestions: [],
      portfolio: { label: 'BFR', url: 'https://adenguo.com/bfr', isSource: true },
    };
    void chat.ask('Tell me about BFR');
    await settle();
    server.replies[0].send(text('I built it.'), extras, DONE);
    await settle();
    expect(chat.announcement).toBe('Answer ready. From my portfolio.');

    server.onLoad(async () =>
      Response.json({
        messages: [
          { role: 'user', content: 'Tell me about BFR', noteSlug: null, extras: null },
          { role: 'assistant', content: 'I built it.', noteSlug: null, extras: { sources: [], ...extras } },
        ],
      }),
    );
    const next = new Conversation();
    await next.load();
    expect(next.exchanges[0].extras).toEqual(extras);
  });
});

describe('coming from the portfolio', () => {
  /** Answers POST /api/chat/return with `reply`, and everything else as before. */
  function onReturn(reply: () => Promise<Response>) {
    const others = fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
    const requested = vi.fn<(body: unknown) => Promise<Response>>(reply);
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url === '/api/chat/return' ? requested(JSON.parse(String(init!.body))) : others(url, init),
    );
    return requested;
  }
  const classes = { remove: vi.fn() };
  beforeEach(() => {
    vi.stubGlobal('arrival', { code: 'abc', question: null });
    vi.stubGlobal('document', { documentElement: { classList: classes } });
  });

  it('exchanges the code once, and only then loads and asks', async () => {
    let answer: (response: Response) => void;
    const requested = onReturn(() => new Promise((resolve) => (answer = resolve)));
    const load = vi.fn(saved(['What is Cloo?', 'A terminal.']));
    server.onLoad(load);

    const loaded = chat.load();
    void chat.load();
    void chat.ask('Is it Rust?');
    await settle();
    expect(requested.mock.calls).toEqual([[{ code: 'abc' }]]);
    expect(chat.isArriving).toBe(true);
    expect(classes.remove).toHaveBeenCalledWith('arriving');
    expect(load).not.toHaveBeenCalled();
    expect(server.questions).toEqual([]);

    answer!(new Response(null, { status: 204 }));
    await loaded;
    await settle();
    expect(chat.isArriving).toBe(false);
    expect(chat.arrivalError).toBe('');
    expect(chat.exchanges.map(({ question }) => question)).toEqual(['What is Cloo?', 'Is it Rust?']);
    expect(server.questions).toHaveLength(1);
    await new Conversation().load();
    expect(requested).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the code no longer works', async () => Response.json({ error: 'Unknown code' }, { status: 404 })],
    ['the server cannot be reached', async () => Promise.reject(new TypeError('offline'))],
  ])('says so when %s, shows what there is, and goes on with the next question', async (_, reply) => {
    onReturn(reply);
    server.onLoad(saved(['Own question', 'Own answer']));

    await chat.load();

    expect(chat.arrivalError).toBe('Your conversation on my portfolio couldn’t be opened here.');
    expect(chat.announcement).toBe(chat.arrivalError);
    expect(chat.exchanges.map(({ question }) => question)).toEqual(['Own question']);
    void chat.ask('Next?');
    await settle();
    expect(chat.arrivalError).toBe('');
    expect(server.questions).toHaveLength(1);
  });
});
