import { handle as authHandle } from './auth';
import { sequence } from '@sveltejs/kit/hooks';
import type { Handle, ServerInit } from '@sveltejs/kit';
import { redirect } from '@sveltejs/kit';
import type { Session } from '@auth/core/types';
import { env } from '$env/dynamic/private';
import { deleteExpiredChatMessages } from '$lib/server/db/chat-messages';
import { AUTHOR_GITHUB_ID, isAuthorSession } from '$lib/server/auth/author';

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);
const CANONICAL_ORIGIN = 'https://glassatlas.dev';
const REDIRECT_HOSTNAMES = new Set(['www.glassatlas.dev']);

const AUTH_BYPASS_SESSION: Session = {
  user: {
    id: AUTHOR_GITHUB_ID,
    name: 'Local Admin',
    email: 'local-admin@glass-atlas.dev',
    image: null,
  },
  expires: '2999-12-31T23:59:59.999Z',
};

function isAuthBypassEnabled(hostname: string): boolean {
  return (
    env.AUTH_BYPASS?.trim().toUpperCase() === 'TRUE' &&
    env.NODE_ENV === 'development' &&
    LOCAL_HOSTNAMES.has(hostname)
  );
}

/**
 * Builds the sign-in redirect URL, preserving the current path and query
 * string as the callbackUrl so the user lands back where they intended
 * after a successful OAuth sign-in.
 *
 * Exported for unit testing only — not part of the public API.
 */
export function buildSigninRedirectUrl(pathname: string, search: string): string {
  const callbackUrl = pathname + search;
  return `/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`;
}

/**
 * Returns the canonical production URL for alternate public hostnames while
 * preserving the path and query string. Other hosts (including localhost and
 * Railway's rollback domain) continue normally.
 */
export function buildCanonicalRedirectUrl(url: URL): string | null {
  if (!REDIRECT_HOSTNAMES.has(url.hostname)) {
    return null;
  }

  const target = new URL(CANONICAL_ORIGIN);
  target.pathname = url.pathname;
  target.search = url.search;

  return target.toString();
}

export const canonicalHostRedirect: Handle = async ({ event, resolve }) => {
  const canonicalUrl = buildCanonicalRedirectUrl(event.url);
  if (canonicalUrl) {
    return new Response(null, {
      status: 308,
      headers: { Location: canonicalUrl },
    });
  }

  return resolve(event);
};

const localAuthBypass: Handle = async ({ event, resolve }) => {
  if (isAuthBypassEnabled(event.url.hostname)) {
    event.locals.auth = async () => AUTH_BYPASS_SESSION;
  }

  return resolve(event);
};

// Intentionally public: it serves presigned GET URLs so bucket-hosted note media
// renders on public note pages without auth.
const PUBLIC_API_ROUTES = new Set(['/api/admin/media/access-url']);

// Being signed in is not enough: the session must belong to the author.
export const adminGuard: Handle = async ({ event, resolve }) => {
  const { pathname, search } = event.url;
  // SvelteKit decodes the path before it picks a route, so `/%61dmin` runs the admin
  // page although the raw path doesn't start with `/admin`. The route ID says what
  // will really run. The raw path still covers addresses with no route.
  const routeId = event.route.id ?? '';
  const isUnder = (prefix: string) => routeId.startsWith(prefix) || pathname.startsWith(prefix);

  if (isUnder('/api/admin')) {
    if (!PUBLIC_API_ROUTES.has(routeId) && !isAuthorSession(await event.locals.auth())) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  } else if (isUnder('/admin') && !isAuthorSession(await event.locals.auth())) {
    redirect(303, buildSigninRedirectUrl(pathname, search));
  }

  return resolve(event);
};

export const securityHeaders: Handle = async ({ event, resolve }) => {
	let response = await resolve(event);

	try {
		response.headers.set('X-Content-Type-Options', 'nosniff');
	} catch {
		// Auth.js answers a failed sign-in with `Response.redirect()`, whose headers
		// can't be changed. Copy it, or the redirect becomes a 500.
		response = new Response(response.body, response);
		response.headers.set('X-Content-Type-Options', 'nosniff');
	}
	response.headers.set(
		'Content-Security-Policy',
		"frame-ancestors 'self' https://adenguo.com https://my-portfolio-sepia-xi-89.vercel.app",
	);
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

	if (env.NODE_ENV !== 'development') {
		response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
	}

	return response;
};

// Not awaited, so a cold database can't delay the server.
export const init: ServerInit = () => {
  if (env.DATABASE_URL) void deleteExpiredChatMessages();
};

export const handle = sequence(
  securityHeaders,
  canonicalHostRedirect,
  authHandle,
  localAuthBypass,
  adminGuard,
);
