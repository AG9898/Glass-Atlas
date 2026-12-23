import { and, asc, eq, gt, lte, min } from 'drizzle-orm';
import { describeError } from './describe-error';
import { db } from './index';
import { chatMessages, type ChatMessageExtras, type ChatMessageRow } from './schema';

const LIFETIME_MS = 24 * 60 * 60 * 1000;

export type SavedChatMessage = Pick<
  ChatMessageRow,
  'role' | 'content' | 'noteSlug' | 'extras' | 'createdAt'
>;

/** A visitor's messages from the last 24 hours, oldest first. */
export async function listChatMessages(sessionHash: string): Promise<SavedChatMessage[]> {
  const messages = await db
    .select({
      role: chatMessages.role,
      content: chatMessages.content,
      noteSlug: chatMessages.noteSlug,
      extras: chatMessages.extras,
      createdAt: chatMessages.createdAt,
    })
    .from(chatMessages)
    .where(and(eq(chatMessages.sessionHash, sessionHash), gt(chatMessages.createdAt, expiryCutoff())))
    .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id));

  // Covers messages another instance saved during a deploy, after this one started.
  if (messages.length > 0) setTimer(messages[0].createdAt.getTime() + LIFETIME_MS);
  return messages;
}

/**
 * Saves a question and its finished answer together. Both get the time the
 * question was sent, so they stay next to each other and expire together.
 */
export async function saveChatExchange(exchange: {
  sessionHash: string;
  question: string;
  answer: string;
  extras: ChatMessageExtras | null;
  noteSlug: string | null;
  askedAt: Date;
}): Promise<void> {
  const { sessionHash, question, answer, extras, noteSlug, askedAt } = exchange;
  if (hasStartedOver(sessionHash, askedAt)) return;
  await db.insert(chatMessages).values([
    { sessionHash, role: 'user', content: question, noteSlug, createdAt: askedAt },
    { sessionHash, role: 'assistant', content: answer, noteSlug, extras, createdAt: askedAt },
  ]);
  saves += 1;
  setTimer(askedAt.getTime() + LIFETIME_MS);
  // The visitor may have started over while this was being saved.
  if (hasStartedOver(sessionHash, askedAt)) {
    await db
      .delete(chatMessages)
      .where(and(eq(chatMessages.sessionHash, sessionHash), lte(chatMessages.createdAt, askedAt)));
  }
}

/** Starts a visitor over. Their message limit lives in another table and is not touched. */
export async function deleteChatMessages(sessionHash: string): Promise<void> {
  markStartedOver(sessionHash);
  await db.delete(chatMessages).where(eq(chatMessages.sessionHash, sessionHash));
  try {
    await followOldestMessage();
  } catch (error) {
    // The messages are gone. The timer that is already set finds the rest.
    console.error('[chat] Could not re-set the expiry timer:', describeError(error));
  }
}

// ---------------------------------------------------------------------------
// Starting over while an answer is on its way
// ---------------------------------------------------------------------------
// Another tab may still be waiting for an answer to a question from before.
// That answer must not turn up in the new conversation. The server runs as one
// process, so memory is enough; only an answer that spans a deploy can slip by.

/** Far longer than any answer takes. */
const REMEMBER_MS = 60 * 60 * 1000;
/** When each visitor last started over, oldest first. */
const startedOver = new Map<string, number>();

function markStartedOver(sessionHash: string): void {
  const now = Date.now();
  startedOver.delete(sessionHash); // so that it goes to the end
  startedOver.set(sessionHash, now);
  for (const [hash, time] of startedOver) {
    if (now - time < REMEMBER_MS) break;
    startedOver.delete(hash);
  }
}

function hasStartedOver(sessionHash: string, askedAt: Date): boolean {
  return askedAt.getTime() <= (startedOver.get(sessionHash) ?? -Infinity);
}

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------
// One timer, set for the moment the oldest message expires. With no messages
// there is no timer, so an idle site never wakes the shared database.

const FIRST_RETRY_MS = 60_000;

let timer: ReturnType<typeof setTimeout> | undefined;
let timerDue = Infinity;
let retryMs = FIRST_RETRY_MS;
let saves = 0;

function expiryCutoff(): Date {
  return new Date(Date.now() - LIFETIME_MS);
}

function stopTimer(): void {
  clearTimeout(timer);
  timer = undefined;
  timerDue = Infinity;
}

/** Sets the timer for `due`, unless it is already set for an earlier time. */
function setTimer(due: number): void {
  if (due >= timerDue) return;
  stopTimer();
  timerDue = due;
  // At least a second, so a clock that is slightly off can't cause a burst of queries.
  timer = setTimeout(
    () => {
      stopTimer();
      void deleteExpiredChatMessages();
    },
    Math.max(due - Date.now(), 1000),
  );
  // Don't keep the process alive just to wait for this.
  timer.unref();
}

/** Points the timer at the oldest message, or stops it when there are none. */
async function followOldestMessage(): Promise<void> {
  const savesBefore = saves;
  const [row] = await db.select({ oldest: min(chatMessages.createdAt) }).from(chatMessages);
  // A message saved during the query may be missing from its result, so its timer stays.
  if (saves === savesBefore) stopTimer();
  if (row?.oldest) setTimer(row.oldest.getTime() + LIFETIME_MS);
}

/** Runs at server start and whenever the timer goes off. Never throws. */
export async function deleteExpiredChatMessages(): Promise<void> {
  try {
    await db.delete(chatMessages).where(lte(chatMessages.createdAt, expiryCutoff()));
    await followOldestMessage();
    retryMs = FIRST_RETRY_MS;
  } catch (error) {
    console.error('[chat] Could not delete expired messages:', describeError(error));
    // Wait longer after each failure, up to a day.
    setTimer(Date.now() + retryMs);
    retryMs = Math.min(retryMs * 2, LIFETIME_MS);
  }
}
