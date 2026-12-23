import { SvelteKitAuth } from '@auth/sveltekit';
import GitHub from '@auth/sveltekit/providers/github';
import { env } from '$env/dynamic/private';
import { building } from '$app/environment';
import { AUTHOR_GITHUB_ID, isAuthorAccount } from '$lib/server/auth/author';

function requiredEnv(name: 'AUTH_GITHUB_ID' | 'AUTH_GITHUB_SECRET' | 'AUTH_SECRET'): string {
  const value = env[name];
  if (value) {
    return value;
  }

  // SvelteKit executes server modules during build analysis. Defer strict
  // env validation to runtime so production builds don't require secrets.
  if (!building) {
    throw new Error(`Missing required Auth.js env var: ${name}`);
  }

  return `__MISSING_${name}__`;
}

const AUTH_GITHUB_ID = requiredEnv('AUTH_GITHUB_ID');
const AUTH_GITHUB_SECRET = requiredEnv('AUTH_GITHUB_SECRET');
const AUTH_SECRET = requiredEnv('AUTH_SECRET');

// Using JWT sessions (no DB adapter).
// @auth/sveltekit@1.0.0 can resolve trustHost=false in production on Docker/Railway,
// so keep trustHost explicitly true here.
// To switch to DB-backed sessions, add adapter: DrizzleAdapter(db) here.
export const { handle, signIn, signOut } = SvelteKitAuth({
  providers: [
    GitHub({
      clientId: AUTH_GITHUB_ID,
      clientSecret: AUTH_GITHUB_SECRET,
      // GitHub names itself in the `iss` parameter when it sends someone back. The
      // @auth/core the built server loads (0.37) has no value for GitHub and refuses it.
      issuer: 'https://github.com/login/oauth',
    }),
  ],
  pages: {
    signIn: '/signin',
    error: '/signin',
  },
  callbacks: {
    // Refuses every GitHub account except the author's.
    signIn: ({ account }) => isAuthorAccount(account),
    // Runs on sign-in and again each time a session is read. Returning null ends
    // the session, so tokens issued before this check existed stop working too.
    jwt: ({ token, account }) => {
      if (account) {
        return isAuthorAccount(account) ? { ...token, githubId: AUTHOR_GITHUB_ID } : null;
      }
      return token.githubId === AUTHOR_GITHUB_ID ? token : null;
    },
    // `isAuthorSession()` in the admin guard reads this ID.
    session: ({ session, token }) => ({
      ...session,
      user: { ...session.user, id: typeof token.githubId === 'string' ? token.githubId : '' },
    }),
  },
  secret: AUTH_SECRET,
  trustHost: true,
});
