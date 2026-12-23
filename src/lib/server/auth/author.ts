import type { Session } from '@auth/core/types';

/**
 * The only GitHub account that may sign in. This is the account's permanent
 * numeric ID (public, not a secret). Never compare the username instead: it can
 * be changed, and someone else can then register the old one.
 */
export const AUTHOR_GITHUB_ID = '186381165';

/** True only for a GitHub sign-in by the author's own account. */
export function isAuthorAccount(
  account: { provider?: string; providerAccountId?: string } | null | undefined,
): boolean {
  return account?.provider === 'github' && account.providerAccountId === AUTHOR_GITHUB_ID;
}

/** True only for a session that carries the author's GitHub ID. */
export function isAuthorSession(session: Session | null | undefined): boolean {
  return session?.user?.id === AUTHOR_GITHUB_ID;
}
