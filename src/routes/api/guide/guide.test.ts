import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted((): Record<string, string | undefined> => ({}));
vi.mock('$env/dynamic/private', () => ({ env: mockEnv }));
vi.mock('$lib/server/db/notes', () => ({ consumeChatRateLimit: vi.fn() }));
vi.mock('$lib/server/db/chat-messages', () => ({
  deleteChatMessages: vi.fn(),
  exchangeHandoffCode: vi.fn(),
  findLimitSessionHash: vi.fn(),
  listChatMessages: vi.fn(),
  mergeHandoffCode: vi.fn(),
  saveHandoffCode: vi.fn(),
}));

import { DrizzleQueryError } from 'drizzle-orm';

const PORTFOLIO = 'https://adenguo.com';
const TOKEN = 'a'.repeat(32);
const CODE = 'c'.repeat(32);
const HASH = /^[a-f0-9]{64}$/;
const ASKED_AT = new Date('2026-12-24T08:15:30.000Z');
const SAVED = [
  { role: 'user' as const, content: 'What is [[this]]?', noteSlug: null, extras: null, createdAt: ASKED_AT },
  { role: 'assistant' as const, content: 'See [[a-note|my note]].', noteSlug: null, extras: null, createdAt: ASKED_AT },
];
const SHOWN = [
  { role: 'user', content: 'What is [[this]]?', at: '2026-12-24T08:15:30.000Z' },
  { role: 'assistant', content: 'See my note.', at: '2026-12-24T08:15:30.000Z' },
];

let db: Awaited<ReturnType<typeof importMocks>>['db'];
let routes: Awaited<ReturnType<typeof importMocks>>['routes'];
let errors: ReturnType<typeof vi.spyOn>;

async function importMocks() {
  return {
    db: vi.mocked(await import('$lib/server/db/chat-messages')),
    routes: {
      guide: await import('./+server'),
      exchange: await import('./handoff/+server'),
      handoff: await import('../chat/handoff/+server'),
      wayBack: await import('./return/+server'),
      arrival: await import('../chat/return/+server'),
    },
  };
}

/** The allowed origins are read once, so another setting needs fresh modules. */
async function start(env: Record<string, string | undefined> = {}) {
  for (const key of Object.keys(mockEnv)) delete mockEnv[key];
  Object.assign(mockEnv, env);
  vi.resetModules();
  ({ db, routes } = await importMocks());
  db.listChatMessages.mockReset().mockResolvedValue(SAVED);
  db.deleteChatMessages.mockReset().mockResolvedValue(undefined);
  db.exchangeHandoffCode.mockReset().mockResolvedValue(SAVED);
  db.mergeHandoffCode.mockReset().mockResolvedValue(SAVED);
  db.saveHandoffCode.mockReset().mockResolvedValue(undefined);
  db.findLimitSessionHash.mockReset();
}

beforeEach(async () => {
  errors?.mockRestore();
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await start();
});

type Handler = (typeof routes)['guide']['GET'];

const setCookie = vi.fn();
beforeEach(() => void setCookie.mockClear());

function call(
  handler: Handler,
  method: string,
  headers: Record<string, string>,
  { body, cookie }: { body?: string; cookie?: string } = {},
): Promise<Response> {
  const url = new URL('https://glassatlas.dev/api');
  const event = {
    request: new Request(url, { method, headers, body }),
    url,
    cookies: { get: (name: string) => (name === 'chat_session' ? cookie : undefined), set: setCookie },
  };
  return Promise.resolve(handler(event as unknown as Parameters<Handler>[0]));
}

const corsHeaders = (res: Response) =>
  [...res.headers.keys()].filter((name) => name.startsWith('access-control-'));
const exchange = (code: unknown = CODE) =>
  call(routes.exchange.POST, 'POST', { origin: PORTFOLIO }, { body: JSON.stringify({ code }) });
const handOver = (cookie?: string, origin = 'https://glassatlas.dev') =>
  call(routes.handoff.POST, 'POST', { origin }, { cookie });
const AS_GUIDE = { origin: PORTFOLIO, authorization: `Bearer ${TOKEN}` };
const goBack = (headers: Record<string, string> = AS_GUIDE, cookie?: string) =>
  call(routes.wayBack.POST, 'POST', headers, { cookie });
const arrive = (cookie?: string, code: unknown = CODE, origin = 'https://glassatlas.dev') =>
  call(routes.arrival.POST, 'POST', { origin }, { body: JSON.stringify({ code }), cookie });

describe('which sites may call the guide', () => {
  const requests = (): [string, Handler][] => [
    ['OPTIONS', routes.guide.OPTIONS],
    ['GET', routes.guide.GET],
    ['DELETE', routes.guide.DELETE],
    ['OPTIONS', routes.exchange.OPTIONS],
    ['POST', routes.exchange.POST],
    ['OPTIONS', routes.wayBack.OPTIONS],
    ['POST', routes.wayBack.POST],
  ];

  async function expectAllowed(origin: string, isAllowed: boolean) {
    for (const [method, handler] of requests()) {
      const body = method === 'POST' ? JSON.stringify({ code: CODE }) : undefined;
      const res = await call(handler, method, { origin }, { body });
      const label = `${method} from ${origin}`;
      expect(res.headers.get('vary'), label).toBe('Origin');
      if (isAllowed) {
        // Without a token there is no conversation to make a code for.
        if (handler === routes.wayBack.POST) expect(res.status, label).toBe(409);
        else expect(res.status, label).toBeLessThan(300);
        expect(res.headers.get('access-control-allow-origin'), label).toBe(origin);
      } else {
        expect(res.status, label).toBe(403);
        expect(corsHeaders(res), label).toEqual([]);
      }
    }
  }

  it('lets the portfolio in, and nobody else', async () => {
    await expectAllowed(PORTFOLIO, true);
    vi.clearAllMocks();
    for (const origin of [
      'https://evil.example',
      'https://adenguo.com.evil.example',
      'http://adenguo.com',
      'http://localhost:3000',
      'null',
      '*',
      '',
    ]) {
      await expectAllowed(origin, false);
    }
    expect((await call(routes.guide.GET, 'GET', {})).status).toBe(403);
    expect(db.listChatMessages).not.toHaveBeenCalled();
    expect(db.exchangeHandoffCode).not.toHaveBeenCalled();
  });

  it('takes the list from the environment, where * means nothing', async () => {
    await start({ GUIDE_ALLOWED_ORIGINS: 'https://one.example, https://two.example,*' });
    await expectAllowed('https://two.example', true);
    await expectAllowed('https://one.example', true);
    await expectAllowed(PORTFOLIO, false);
    await expectAllowed('https://evil.example', false);
    await expectAllowed('*', false);
  });

  it('lets localhost in during development only, even when it is listed', async () => {
    await start({ NODE_ENV: 'development' });
    await expectAllowed('http://localhost:3000', true);
    await expectAllowed('http://127.0.0.1:3000', true);
    await expectAllowed('http://localhost.evil.example', false);
    await start({ NODE_ENV: 'production', GUIDE_ALLOWED_ORIGINS: 'http://localhost:3000' });
    await expectAllowed('http://localhost:3000', false);
  });

  it('answers a preflight with what the guide sends', async () => {
    const res = await call(routes.guide.OPTIONS, 'OPTIONS', { origin: PORTFOLIO });

    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, POST, DELETE');
    expect(res.headers.get('access-control-allow-headers')).toBe('Authorization, Content-Type');
    expect(res.headers.has('access-control-allow-credentials')).toBe(false);
  });
});

describe('GET and DELETE /api/guide', () => {
  const headers = { origin: PORTFOLIO, authorization: `Bearer ${TOKEN}` };

  it("returns the token's conversation, with note links as words", async () => {
    const res = await call(routes.guide.GET, 'GET', headers);

    expect(await res.json()).toEqual({ messages: SHOWN });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('starts that conversation over', async () => {
    const res = await call(routes.guide.DELETE, 'DELETE', headers);

    expect(res.status).toBe(204);
    await call(routes.guide.GET, 'GET', headers);
    expect(db.deleteChatMessages.mock.calls).toEqual(db.listChatMessages.mock.calls);
  });

  it("gives a token another hash than the same value as the chat's cookie", async () => {
    await call(routes.guide.GET, 'GET', headers);
    await handOver(TOKEN);

    const [[asGuide], [asCookie]] = db.listChatMessages.mock.calls;
    expect(asGuide).toMatch(HASH);
    expect(asCookie).toMatch(HASH);
    expect(asGuide).not.toBe(asCookie);
  });

  it.each([undefined, 'Bearer', 'Bearer nonsense', TOKEN, `Basic ${TOKEN}`])(
    'has nothing for %s, whatever cookie comes with it',
    async (authorization) => {
      const sent = { origin: PORTFOLIO, ...(authorization && { authorization }) };
      const read = await call(routes.guide.GET, 'GET', sent, { cookie: TOKEN });
      const deleted = await call(routes.guide.DELETE, 'DELETE', sent, { cookie: TOKEN });

      expect(await read.json()).toEqual({ messages: [] });
      expect(deleted.status).toBe(204);
      expect(db.listChatMessages).not.toHaveBeenCalled();
      expect(db.deleteChatMessages).not.toHaveBeenCalled();
    },
  );
});

describe('the handoff', () => {
  it('stores the hash of a new code and gives the code to the visitor', async () => {
    const res = await handOver(TOKEN);
    const { code } = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(corsHeaders(res)).toEqual([]);
    expect(code).toMatch(/^[a-f0-9]{32}$/);
    const [sessionHash, codeHash] = db.saveHandoffCode.mock.calls[0];
    expect(sessionHash).toBe(db.listChatMessages.mock.calls[0][0]);
    expect(codeHash).toMatch(HASH);

    await exchange(code);
    expect(db.exchangeHandoffCode.mock.calls[0][0]).toBe(codeHash);
  });

  it.each([PORTFOLIO, 'https://evil.example', 'http://glassatlas.dev', 'null', ''])(
    'makes no code for a request from "%s"',
    async (origin) => {
      expect((await handOver(TOKEN, origin)).status).toBe(403);
      expect((await call(routes.handoff.POST, 'POST', {}, { cookie: TOKEN })).status).toBe(403);
      expect(db.saveHandoffCode).not.toHaveBeenCalled();
    },
  );

  it('makes no code without a conversation', async () => {
    expect((await handOver()).status).toBe(409);
    expect((await handOver('nonsense')).status).toBe(409);
    expect(db.listChatMessages).not.toHaveBeenCalled();
    db.listChatMessages.mockResolvedValue([]);
    expect((await handOver(TOKEN)).status).toBe(409);
    expect(db.saveHandoffCode).not.toHaveBeenCalled();
  });

  it('exchanges a code for a new token that opens the copy', async () => {
    const res = await exchange();
    const { token, messages } = await res.json();

    expect(messages).toEqual(SHOWN);
    expect(res.headers.get('cache-control')).toBe('no-store');
    await call(routes.guide.GET, 'GET', { origin: PORTFOLIO, authorization: `Bearer ${token}` });
    expect(db.exchangeHandoffCode.mock.calls[0][1]).toBe(db.listChatMessages.mock.calls[0][0]);
    expect((await (await exchange()).json()).token).not.toBe(token);
  });

  it('says the same about every code that does not work', async () => {
    db.exchangeHandoffCode.mockResolvedValue(null);
    const seen = [];
    for (const code of [CODE, 'nonsense', '']) {
      const res = await exchange(code);
      seen.push([res.status, await res.text(), [...res.headers]]);
    }
    expect(seen[0][0]).toBe(404);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
  });

  it.each(['not json', 'null', '[]', '{}', '{"code":1}'])('refuses the body %s', async (body) => {
    const res = await call(routes.exchange.POST, 'POST', { origin: PORTFOLIO }, { body });

    expect(res.status).toBe(400);
    expect(corsHeaders(res)).toEqual(['access-control-allow-origin']);
  });
});

describe('the way back', () => {
  it("makes a code for the token's conversation, which only the exchange here takes", async () => {
    const res = await goBack();
    const { code } = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(code).toMatch(/^[a-f0-9]{32}$/);
    const [sessionHash, codeHash] = db.saveHandoffCode.mock.calls[0];
    expect(sessionHash).toBe(db.listChatMessages.mock.calls[0][0]);
    expect(codeHash).toMatch(HASH);

    await arrive(TOKEN, code);
    await arrive(undefined, code);
    await exchange(code);
    expect(db.mergeHandoffCode.mock.calls[0][0]).toBe(codeHash);
    expect(db.exchangeHandoffCode.mock.calls[0][0]).toBe(codeHash);
    expect(db.exchangeHandoffCode.mock.calls[1][0]).not.toBe(codeHash);
  });

  it('makes no code without a token that has a conversation, whatever cookie comes with it', async () => {
    expect((await goBack({ origin: PORTFOLIO }, TOKEN)).status).toBe(409);
    expect((await goBack({ origin: PORTFOLIO, authorization: 'Bearer nonsense' }, TOKEN)).status).toBe(409);
    expect(db.listChatMessages).not.toHaveBeenCalled();
    db.listChatMessages.mockResolvedValue([]);
    expect((await goBack()).status).toBe(409);
    expect(db.saveHandoffCode).not.toHaveBeenCalled();
  });

  it("adds to the visitor's own conversation, and leaves their cookie", async () => {
    const res = await arrive(TOKEN);

    expect(res.status).toBe(204);
    expect(res.headers.get('cache-control')).toBe('no-store');
    await handOver(TOKEN);
    expect(db.mergeHandoffCode.mock.calls[0][1]).toBe(db.listChatMessages.mock.calls[0][0]);
    expect(db.exchangeHandoffCode).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });

  it.each([undefined, 'nonsense'])('gives a visitor with the cookie %s a session with the copy', async (cookie) => {
    expect((await arrive(cookie)).status).toBe(204);

    const [name, token, options] = setCookie.mock.calls[0];
    expect(name).toBe('chat_session');
    expect(options).toMatchObject({ httpOnly: true, sameSite: 'lax', secure: true, path: '/' });
    await handOver(token);
    expect(db.exchangeHandoffCode.mock.calls[0][1]).toBe(db.listChatMessages.mock.calls[0][0]);
    expect(db.mergeHandoffCode).not.toHaveBeenCalled();
  });

  it.each([PORTFOLIO, 'https://evil.example', 'http://glassatlas.dev', 'null', ''])(
    'takes no code from "%s"',
    async (origin) => {
      expect((await arrive(TOKEN, CODE, origin)).status).toBe(403);
      expect(db.mergeHandoffCode).not.toHaveBeenCalled();
    },
  );

  it('says the same about every code that does not work, and sets no cookie', async () => {
    db.mergeHandoffCode.mockResolvedValue(null);
    db.exchangeHandoffCode.mockResolvedValue(null);
    const seen = [];
    for (const cookie of [TOKEN, undefined]) {
      for (const code of [CODE, 'nonsense', '']) {
        const res = await arrive(cookie, code);
        seen.push([res.status, await res.text(), [...res.headers]]);
      }
    }
    expect(seen[0][0]).toBe(404);
    for (const one of seen) expect(one).toEqual(seen[0]);
    expect(setCookie).not.toHaveBeenCalled();
  });

  it.each([1, null, []])('refuses %j as a code', async (code) => {
    expect((await arrive(TOKEN, code)).status).toBe(400);
    expect(db.mergeHandoffCode).not.toHaveBeenCalled();
  });
});

it('answers 503 when the database is down, and logs no token, code or hash', async () => {
  const fail = async (...params: string[]) => {
    throw new DrizzleQueryError('select', params, Object.assign(new Error('down'), { code: '57P03' }));
  };
  db.listChatMessages.mockImplementation(fail);
  db.deleteChatMessages.mockImplementation(fail);
  db.exchangeHandoffCode.mockImplementation(fail);
  db.mergeHandoffCode.mockImplementation(fail);
  const headers = { origin: PORTFOLIO, authorization: `Bearer ${TOKEN}` };

  const responses = [
    await call(routes.guide.GET, 'GET', headers),
    await call(routes.guide.DELETE, 'DELETE', headers),
    await exchange(),
    await handOver(TOKEN),
    await goBack(),
    await arrive(TOKEN),
    await arrive(),
  ];
  expect(setCookie).not.toHaveBeenCalled();
  db.listChatMessages.mockResolvedValue(SAVED);
  db.saveHandoffCode.mockImplementation(fail);
  responses.push(await handOver(TOKEN), await goBack());

  expect(responses.map((res) => res.status)).toEqual(Array(9).fill(503));
  expect(errors).toHaveBeenCalledTimes(9);
  for (const line of errors.mock.calls) {
    expect(line.join(' ')).toMatch(/^\[(guide|chat)\] Failed to [a-z ]+: Database query failed: 57P03$/);
  }
});

describe('the message limit', () => {
  it("counts against the visitor's limit after a handoff, and its own without one", async () => {
    const { consumeChatRateLimit } = await import('$lib/server/db/notes');
    const { consumeMessage } = await import('$lib/server/chat-session');
    const usesLimitOf: Record<string, string> = { 'guide-1': 'visitor-1', 'visitor-2': 'visitor-1' };
    db.findLimitSessionHash.mockImplementation(async (hash) => usesLimitOf[hash] ?? hash);

    await consumeMessage('visitor-1');
    await consumeMessage('guide-1');
    await consumeMessage('visitor-2');
    await consumeMessage('guide-2');

    const limit = { maxMessages: 50, windowMs: 24 * 60 * 60 * 1000 };
    expect(vi.mocked(consumeChatRateLimit).mock.calls).toEqual([
      [{ sessionHash: 'visitor-1', ...limit }],
      [{ sessionHash: 'visitor-1', ...limit }],
      [{ sessionHash: 'visitor-1', ...limit }],
      [{ sessionHash: 'guide-2', ...limit }],
    ]);
  });
});
