import { and, asc, eq, gt, isNotNull, lte, min, notExists, sql } from 'drizzle-orm';
import { alias, type WithSubqueryWithSelection } from 'drizzle-orm/pg-core';
import { describeError } from './describe-error';
import { db } from './index';
import { chatHandoffs, chatMessages, type ChatMessageRow } from './schema';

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
  extras: ChatMessageRow['extras'];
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

/**
 * Starts a visitor over. Their message limit lives in another table and is not touched, and neither is
 * a copy they already handed over.
 */
export async function deleteChatMessages(sessionHash: string): Promise<void> {
  markStartedOver(sessionHash);
  await db.delete(chatMessages).where(eq(chatMessages.sessionHash, sessionHash));
  try {
    await followOldestMessage();
    await db
      .delete(chatHandoffs)
      .where(and(eq(chatHandoffs.sessionHash, sessionHash), isNotNull(chatHandoffs.codeHash)));
  } catch (error) {
    // The messages are gone. The timer that is already set finds the rest.
    console.error('[chat] Could not clean up after a deletion:', describeError(error));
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
// Handing a conversation over, to the guide on adenguo.com or back
// ---------------------------------------------------------------------------
// The guide has sessions of its own, so everything above works for it too. The routes hash the codes of
// the two directions differently, so neither site can use a code that is meant for the other.

const CODE_LIFETIME_MS = 5 * 60 * 1000;

/** Saves a code that can be exchanged once, for the next five minutes. */
export async function saveHandoffCode(sessionHash: string, codeHash: string): Promise<void> {
  await deleteExpiredHandoffCodes();
  await db.insert(chatHandoffs).values({ sessionHash, codeHash, createdAt: new Date() });
}

/**
 * Uses a code for a new session: copies the messages to it, and gives it the message limit of the
 * session they come from. Returns them oldest first, or null when the code is unknown, used or expired.
 */
export function exchangeHandoffCode(
  codeHash: string,
  newSessionHash: string,
): Promise<HandedOverMessage[] | null> {
  const code = alias(chatHandoffs, 'code');
  const origin = alias(chatHandoffs, 'origin');
  const used = db.$with('used').as(
    db
      .update(chatHandoffs)
      .set({
        codeHash: null,
        newSessionHash,
        // A session that was made from another one passes that one's limit on, however long the chain.
        sessionHash: sql`coalesce(${origin.sessionHash}, ${code.sessionHash})`,
      })
      // Joined with itself, because the update returns only what the row is afterwards.
      .from(code)
      .leftJoin(origin, eq(origin.newSessionHash, code.sessionHash))
      .where(and(eq(chatHandoffs.id, code.id), isUsable(codeHash)))
      .returning({ sessionHash: code.sessionHash }),
  );
  return copyMessages(used, newSessionHash);
}

/** The last exchange into each conversation. */
const merging = new Map<string, Promise<unknown>>();

/**
 * Uses a code for somebody who has a session already: adds the messages it lacks. It keeps its own
 * message limit. Returns those messages, or null as above.
 */
export async function mergeHandoffCode(
  codeHash: string,
  sessionHash: string,
): Promise<HandedOverMessage[] | null> {
  // One at a time for each conversation: two codes at once would both find the same message missing.
  const previous = merging.get(sessionHash);
  const merged = (async () => {
    await previous?.catch(() => {});
    const used = db
      .$with('used')
      .as(db.delete(chatHandoffs).where(isUsable(codeHash)).returning({ sessionHash: chatHandoffs.sessionHash }));
    return copyMessages(used, sessionHash);
  })();
  merging.set(sessionHash, merged);
  try {
    return await merged;
  } finally {
    if (merging.get(sessionHash) === merged) merging.delete(sessionHash);
  }
}

type HandedOverMessage = Omit<SavedChatMessage, 'noteSlug'>;
type UsedCode = WithSubqueryWithSelection<{ sessionHash: typeof chatHandoffs.sessionHash }, 'used'>;

const isUsable = (codeHash: string) =>
  and(eq(chatHandoffs.codeHash, codeHash), gt(chatHandoffs.createdAt, codeCutoff()));

/**
 * Copies the messages that `sessionHash` lacks from the session of the code. Using the code and copying
 * are one statement, so two requests can't both use a code, and a code whose copy failed still works.
 */
async function copyMessages(used: UsedCode, sessionHash: string): Promise<HandedOverMessage[] | null> {
  const own = alias(chatMessages, 'own');
  const isMissing = notExists(
    db
      .select({ id: own.id })
      .from(own)
      .where(
        and(
          eq(own.sessionHash, sessionHash),
          // A copy keeps its time to the millisecond, and one question is sent with its answer.
          eq(own.createdAt, chatMessages.createdAt),
          eq(own.role, chatMessages.role),
          eq(own.content, chatMessages.content),
        ),
      ),
  );
  const copied = db.$with('copied').as(
    db
      .insert(chatMessages)
      .select(
        db
          .select({
            // Drizzle has no other way to leave the ID to the database here.
            id: sql<number>`nextval(pg_get_serial_sequence('glass_atlas.chat_messages', 'id'))`.as('id'),
            sessionHash: sql<string>`${sessionHash}`.as('session_hash'),
            role: chatMessages.role,
            content: chatMessages.content,
            noteSlug: chatMessages.noteSlug,
            extras: chatMessages.extras,
            createdAt: chatMessages.createdAt,
          })
          .from(chatMessages)
          .innerJoin(used, eq(chatMessages.sessionHash, used.sessionHash))
          .where(and(gt(chatMessages.createdAt, expiryCutoff()), isMissing))
          // The new IDs follow this order, which keeps each question before its answer.
          .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id)),
      )
      .returning({
        id: chatMessages.id,
        role: chatMessages.role,
        content: chatMessages.content,
        extras: chatMessages.extras,
        createdAt: chatMessages.createdAt,
      }),
  );
  const rows = await db
    .with(used, copied)
    .select({
      message: {
        role: copied.role,
        content: copied.content,
        extras: copied.extras,
        createdAt: copied.createdAt,
      },
    })
    .from(used)
    .leftJoin(copied, sql`true`)
    .orderBy(asc(copied.createdAt), asc(copied.id));

  if (rows.length === 0) return null;
  // When there was nothing to copy, there is one row without a message.
  const messages = rows.flatMap(({ message }) => message ?? []);
  // Covers messages another instance saved, as in listChatMessages().
  if (messages.length > 0) setTimer(messages[0].createdAt.getTime() + LIFETIME_MS);
  return messages;
}

/** The session whose message limit a session uses: the one it was first made from, or its own. */
export async function findLimitSessionHash(sessionHash: string): Promise<string> {
  const [handoff] = await db
    .select({ sessionHash: chatHandoffs.sessionHash })
    .from(chatHandoffs)
    .where(eq(chatHandoffs.newSessionHash, sessionHash));
  return handoff?.sessionHash ?? sessionHash;
}

function codeCutoff(): Date {
  return new Date(Date.now() - CODE_LIFETIME_MS);
}

/**
 * Runs when a code is made and with the clean-up below. No timer of its own: a code comes from a
 * conversation, and when that expires the clean-up runs anyway.
 */
async function deleteExpiredHandoffCodes(): Promise<void> {
  await db
    .delete(chatHandoffs)
    .where(and(isNotNull(chatHandoffs.codeHash), lte(chatHandoffs.createdAt, codeCutoff())));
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
    await deleteExpiredHandoffCodes();
    retryMs = FIRST_RETRY_MS;
  } catch (error) {
    console.error('[chat] Could not delete expired messages:', describeError(error));
    // Wait longer after each failure, up to a day.
    setTimer(Date.now() + retryMs);
    retryMs = Math.min(retryMs * 2, LIFETIME_MS);
  }
}
