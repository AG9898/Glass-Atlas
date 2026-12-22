import { DrizzleQueryError } from 'drizzle-orm';

/**
 * An error as one line that is safe to log. Drizzle puts a failed query's
 * parameters in its message, and for the chat those are the visitor's words.
 */
export function describeError(error: unknown): string {
  if (error instanceof DrizzleQueryError) {
    const { code, message } = Object(error.cause) as { code?: unknown; message?: unknown };
    return `Database query failed: ${code ?? message ?? 'unknown reason'}`;
  }
  return error instanceof Error ? error.message : String(error);
}
