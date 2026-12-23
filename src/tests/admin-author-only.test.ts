/**
 * Only the author's GitHub account may reach the admin.
 *
 * These tests run the real hooks and the real Auth.js handler. Only GitHub itself
 * is faked, so they cover the whole path: sign in, callback, session cookie, guard.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Handle, RequestEvent } from '@sveltejs/kit';
import { isRedirect } from '@sveltejs/kit';
import type { Session } from '@auth/core/types';
import { encode } from '@auth/core/jwt';
import authSource from '../auth.ts?raw';
import { adminGuard, handle } from '../hooks.server';
import { AUTHOR_GITHUB_ID, isAuthorAccount, isAuthorSession } from '$lib/server/auth/author';

const SECRET = vi.hoisted(() => 'test-auth-secret-32-chars-minimum!!');

vi.mock('$env/dynamic/private', () => ({
  env: {
    AUTH_GITHUB_ID: 'test-github-id',
    AUTH_GITHUB_SECRET: 'test-github-secret',
    AUTH_SECRET: SECRET,
    AUTH_BYPASS: '',
    NODE_ENV: 'production',
  },
}));

const ORIGIN = 'https://glassatlas.dev';
const SESSION_COOKIE = '__Secure-authjs.session-token';
const STRANGER_ID = '1234567';

// `sequence()` reads SvelteKit's request store, which the server normally sets up.
// SvelteKit doesn't publish types for this module.
const { with_request_store: withRequestStore } = await vi.importActual<{
  with_request_store: <T>(store: unknown, fn: () => T) => T;
}>('@sveltejs/kit/internal/server');
const state = {
  tracing: { record_span: ({ fn }: { fn: (span: unknown) => unknown }) => fn(undefined) },
};

type Jar = Map<string, string>;
type Reply = { status: number; location: string | null; reachedPage: boolean; body?: string };

/** Sends one request through a hook, keeping cookies in `jar` as a browser would. */
async function send(
  hook: Handle,
  path: string,
  jar: Jar = new Map(),
  init: RequestInit = {},
  auth?: () => Promise<Session | null>,
  routeId: string | null = path.split('?')[0],
): Promise<Reply> {
  const headers = new Headers(init.headers);
  if (jar.size) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
  const url = new URL(path, ORIGIN);
  const setCookie = (name: string, value: string) => {
    if (value) jar.set(name, value);
    else jar.delete(name);
  };
  let reachedPage = false;
  const event = {
    url,
    route: { id: routeId },
    request: new Request(url, { ...init, headers }),
    locals: auth ? { auth } : {},
    cookies: {
      get: (name: string) => jar.get(name),
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      set: setCookie,
      delete: (name: string) => jar.delete(name),
    },
    setHeaders: () => {},
  } as unknown as RequestEvent;

  try {
    const response = await withRequestStore({ event, state }, () =>
      hook({
        event,
        resolve: async () => {
          reachedPage = true;
          return new Response('page');
        },
      }),
    );
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      const at = pair.indexOf('=');
      setCookie(decodeURIComponent(pair.slice(0, at)), decodeURIComponent(pair.slice(at + 1)));
    }
    return {
      status: response.status,
      location: response.headers.get('location'),
      reachedPage,
      body: await response.text(),
    };
  } catch (thrown) {
    if (isRedirect(thrown)) return { status: thrown.status, location: thrown.location, reachedPage };
    throw thrown;
  }
}

/** Goes through the whole GitHub sign-in as the account with this ID. */
async function signInAs(
  githubId: number,
  login: string,
  iss = 'https://github.com/login/oauth',
): Promise<{ jar: Jar; callback: Reply }> {
  const jar: Jar = new Map();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith('https://github.com/login/oauth/access_token')) {
        return Response.json({ access_token: 'token', token_type: 'bearer', scope: 'read:user' });
      }
      if (url === 'https://api.github.com/user') {
        return Response.json({ id: githubId, login, name: login, email: `${login}@example.com`, avatar_url: null });
      }
      throw new Error(`Unexpected request to ${url}`);
    }),
  );

  const csrfToken = 'a'.repeat(64);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(csrfToken + SECRET));
  const hash = Buffer.from(digest).toString('hex');
  jar.set('__Host-authjs.csrf-token', `${csrfToken}|${hash}`);

  const start = await send(handle, '/auth/signin/github', jar, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
    body: new URLSearchParams({ csrfToken, callbackUrl: `${ORIGIN}/admin` }),
  });
  const github = new URL(start.location ?? '');
  expect(github.origin).toBe('https://github.com');

  const query = new URLSearchParams({ code: 'code', iss });
  const state = github.searchParams.get('state');
  if (state) query.set('state', state);
  return { jar, callback: await send(handle, `/auth/callback/github?${query}`, jar) };
}

async function sessionToken(claims: Record<string, unknown>): Promise<Jar> {
  const token = { name: 'Someone', email: 'someone@example.com', sub: 'random-id', ...claims };
  return new Map([[SESSION_COOKIE, await encode({ token, secret: SECRET, salt: SESSION_COOKIE })]]);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('signing in with GitHub', () => {
  it("lets the author's account in", async () => {
    const { jar, callback } = await signInAs(Number(AUTHOR_GITHUB_ID), 'author');
    expect(callback.location).toBe(`${ORIGIN}/admin`);
    expect(jar.has(SESSION_COOKIE)).toBe(true);
    expect((await send(handle, '/admin', jar)).reachedPage).toBe(true);
    expect((await send(handle, '/api/admin/notes/review', jar)).reachedPage).toBe(true);
  });

  it("refuses any other account, even one using the author's username", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { jar, callback } = await signInAs(Number(STRANGER_ID), 'AG9898');
    expect(callback).toMatchObject({ status: 302, location: `${ORIGIN}/signin?error=AccessDenied` });
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    expect((await send(handle, '/admin', jar)).reachedPage).toBe(false);
  });
});

describe('the sender GitHub names in the callback', () => {
  it('is refused when it is not GitHub', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { jar, callback } = await signInAs(Number(AUTHOR_GITHUB_ID), 'author', 'https://example.com');
    expect(callback.location).toBe(`${ORIGIN}/signin?error=Configuration`);
    expect(jar.has(SESSION_COOKIE)).toBe(false);
  });

  // The installed copies of @auth/core differ, and the older one the built server
  // loads has no default, so the setting must be ours.
  it('is set in our own config', () => {
    expect(authSource).toContain("issuer: 'https://github.com/login/oauth'");
  });
});

describe('sessions that already exist', () => {
  it.each([
    ['issued before the check, with no GitHub ID', {}],
    ["carrying another account's ID", { githubId: STRANGER_ID }],
    ['carrying the ID as a number', { githubId: Number(AUTHOR_GITHUB_ID) }],
  ])('rejects one %s', async (_name, claims) => {
    const page = await send(handle, '/admin/notes/new', await sessionToken(claims));
    expect(page).toMatchObject({
      status: 303,
      location: '/signin?callbackUrl=%2Fadmin%2Fnotes%2Fnew',
      reachedPage: false,
    });
    const api = await send(handle, '/api/admin/notes/review', await sessionToken(claims));
    expect(api).toMatchObject({ status: 401, reachedPage: false });
    // Not only blocked by the guard: Auth.js no longer treats it as signed in.
    expect((await send(handle, '/auth/session', await sessionToken(claims))).body).toBe('null');
  });

  it('still shows public pages to someone with a rejected session', async () => {
    expect((await send(handle, '/notes', await sessionToken({}))).reachedPage).toBe(true);
  });
});

describe('adminGuard', () => {
  const as = (user: Session['user'] | null) => async () =>
    user ? ({ user, expires: '2999-01-01T00:00:00.000Z' } as Session) : null;

  // The guard must hold by itself, without relying on the Auth.js callbacks.
  it.each([
    ['nobody', null],
    ['a session with no ID', { name: 'Someone' }],
    ['another account', { id: STRANGER_ID }],
  ])('blocks %s', async (_name, user) => {
    expect((await send(adminGuard, '/admin', new Map(), {}, as(user))).reachedPage).toBe(false);
    expect((await send(adminGuard, '/api/admin/x', new Map(), {}, as(user))).status).toBe(401);
  });

  it.each([
    ['/%61dmin', '/admin', 303],
    ['/adm%69n/notes/new', '/admin/notes/new', 303],
    ['/api/%61dmin/notes/review', '/api/admin/notes/review', 401],
    ['/%61pi/admin/media/upload-url', '/api/admin/media/upload-url', 401],
  ])('blocks %s, which SvelteKit decodes to an admin route', async (path, route, status) => {
    const reply = await send(adminGuard, path, new Map(), {}, as(null), route);
    expect(reply).toMatchObject({ status, reachedPage: false });
  });

  it('blocks admin addresses that match no route', async () => {
    expect((await send(adminGuard, '/admin/nope', new Map(), {}, as(null), null)).status).toBe(303);
  });

  it('keeps note media public, and only that endpoint', async () => {
    const media = '/api/admin/media/access-url';
    expect((await send(adminGuard, `${media}?key=x`, new Map(), {}, as(null))).reachedPage).toBe(true);
    expect((await send(adminGuard, `${media}/more`, new Map(), {}, as(null), null)).status).toBe(401);
  });

  it('lets the author through', async () => {
    const author = as({ id: AUTHOR_GITHUB_ID });
    expect((await send(adminGuard, '/admin', new Map(), {}, author)).reachedPage).toBe(true);
  });
});

describe('author checks', () => {
  it('needs both GitHub and the right ID', () => {
    expect(isAuthorAccount({ provider: 'github', providerAccountId: AUTHOR_GITHUB_ID })).toBe(true);
    expect(isAuthorAccount({ provider: 'gitlab', providerAccountId: AUTHOR_GITHUB_ID })).toBe(false);
    expect(isAuthorAccount({ provider: 'github', providerAccountId: STRANGER_ID })).toBe(false);
    expect(isAuthorAccount(null)).toBe(false);
    expect(isAuthorSession(null)).toBe(false);
  });
});
