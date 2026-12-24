import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted((): Record<string, string | undefined> => ({}));
vi.mock('$env/dynamic/private', () => ({ env: mockEnv }));
vi.mock('$lib/server/db/notes', () => ({ consumeChatRateLimit: vi.fn() }));
vi.mock('$lib/server/db/chat-messages', () => ({
  deleteChatMessages: vi.fn(),
  exchangeHandoffCode: vi.fn(),
  findLimitSessionHash: vi.fn(),
  listChatMessages: vi.fn(),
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
  db.saveHandoffCode.mockReset().mockResolvedValue(undefined);
  db.findLimitSessionHash.mockReset();
}

beforeEach(async () => {
  errors?.mockRestore();
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await start();
});

type Handler = (typeof routes)['guide']['GET'];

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
    cookies: { get: (name: string) => (name === 'chat_session' ? cookie : undefined) },
  };
  return Promise.resolve(handler(event as unknown as Parameters<Handler>[0]));
}

const corsHeaders = (res: Response) =>
  [...res.headers.keys()].filter((name) => name.startsWith('access-control-'));
const exchange = (code: unknown = CODE) =>
  call(routes.exchange.POST, 'POST', { origin: PORTFOLIO }, { body: JSON.stringify({ code }) });
const handOver = (cookie?: string, origin = 'https://glassatlas.dev') =>
  call(routes.handoff.POST, 'POST', { origin }, { cookie });

describe('which sites may call the guide', () => {
  const requests = (): [string, Handler][] => [
    ['OPTIONS', routes.guide.OPTIONS],
    ['GET', routes.guide.GET],
    ['DELETE', routes.guide.DELETE],
    ['OPTIONS', routes.exchange.OPTIONS],
    ['POST', routes.exchange.POST],
  ];

  async function expectAllowed(origin: string, isAllowed: boolean) {
    for (const [method, handler] of requests()) {
      const body = method === 'POST' ? JSON.stringify({ code: CODE }) : undefined;
      const res = await call(handler, method, { origin }, { body });
      const label = `${method} from ${origin}`;
      expect(res.headers.get('vary'), label).toBe('Origin');
      if (isAllowed) {
        expect(res.status, label).toBeLessThan(300);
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

it('answers 503 when the database is down, and logs no token, code or hash', async () => {
  const fail = async (...params: string[]) => {
    throw new DrizzleQueryError('select', params, Object.assign(new Error('down'), { code: '57P03' }));
  };
  db.listChatMessages.mockImplementation(fail);
  db.deleteChatMessages.mockImplementation(fail);
  db.exchangeHandoffCode.mockImplementation(fail);
  const headers = { origin: PORTFOLIO, authorization: `Bearer ${TOKEN}` };

  const responses = [
    await call(routes.guide.GET, 'GET', headers),
    await call(routes.guide.DELETE, 'DELETE', headers),
    await exchange(),
    await handOver(TOKEN),
  ];
  db.listChatMessages.mockResolvedValue(SAVED);
  db.saveHandoffCode.mockImplementation(fail);
  responses.push(await handOver(TOKEN));

  expect(responses.map((res) => res.status)).toEqual([503, 503, 503, 503, 503]);
  expect(errors).toHaveBeenCalledTimes(5);
  for (const line of errors.mock.calls) {
    expect(line.join(' ')).toMatch(/^\[(guide|chat)\] Failed to [a-z ]+: Database query failed: 57P03$/);
  }
});

describe('the message limit', () => {
  it("counts against the visitor's limit after a handoff, and its own without one", async () => {
    const { consumeChatRateLimit } = await import('$lib/server/db/notes');
    const { consumeMessage } = await import('$lib/server/chat-session');
    const { consumeGuideMessage } = await import('$lib/server/guide-session');
    db.findLimitSessionHash.mockImplementation(async (hash) => (hash === 'guide-1' ? 'visitor-1' : hash));

    await consumeMessage('visitor-1');
    await consumeGuideMessage('guide-1');
    await consumeGuideMessage('guide-2');

    const limit = { maxMessages: 50, windowMs: 24 * 60 * 60 * 1000 };
    expect(vi.mocked(consumeChatRateLimit).mock.calls).toEqual([
      [{ sessionHash: 'visitor-1', ...limit }],
      [{ sessionHash: 'visitor-1', ...limit }],
      [{ sessionHash: 'guide-2', ...limit }],
    ]);
  });
});
