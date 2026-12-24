import { json, type RequestHandler } from '@sveltejs/kit';
import { checkAnswerLinks, makeFixedStream, putBefore, startReply } from '$lib/server/answer-stream';
import { recentExchanges, type Exchange } from '$lib/server/chat-follow-up';
import { generateSessionToken } from '$lib/server/chat-session';
import { createLinkCheck } from '$lib/server/chat-steer';
import {
  deleteChatMessages,
  listChatMessages,
  saveChatExchange,
} from '$lib/server/db/chat-messages';
import { describeError } from '$lib/server/db/describe-error';
import { listPublishedNoteCatalog } from '$lib/server/db/notes';
import {
  answerSmallTalk,
  buildGuideMessages,
  knownPlace,
  readGuideRequest,
} from '$lib/server/guide';
import {
  chooseAction,
  chooseLinks,
  comesAlone,
  createIdCheck,
  decideAction,
  readCommand,
  type GuideExtras,
  type GuideQuestion,
  type OfferedNote,
} from '$lib/server/guide-actions';
import { hideGuideBlocks, parseBlock, readGuideAnswer } from '$lib/server/guide-block';
import {
  answerPreflight,
  consumeGuideMessage,
  forGuide,
  hashGuideToken,
  readGuideSessionHash,
  toGuideMessages,
} from '$lib/server/guide-session';
import { choosePortfolioText, type PortfolioChoice } from '$lib/server/portfolio-choice';
import { getPortfolioContent } from '$lib/server/portfolio-content';

// The guide on adenguo.com: its answers and the visitor's conversation. See docs/GUIDE_API.md.

export const OPTIONS: RequestHandler = answerPreflight;

export const GET: RequestHandler = forGuide(async ({ request }) => {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const sessionHash = await readGuideSessionHash(request);
    const messages = sessionHash ? await listChatMessages(sessionHash) : [];
    return json({ messages: toGuideMessages(messages) }, { headers });
  } catch (err: unknown) {
    console.error('[guide] Failed to load a conversation:', describeError(err));
    return json({ error: 'Could not load the conversation' }, { status: 503, headers });
  }
});

export const DELETE: RequestHandler = forGuide(async ({ request }) => {
  try {
    const sessionHash = await readGuideSessionHash(request);
    if (sessionHash) await deleteChatMessages(sessionHash);
    return new Response(null, { status: 204 });
  } catch (err: unknown) {
    console.error('[guide] Failed to delete a conversation:', describeError(err));
    return json({ error: 'Could not delete the conversation' }, { status: 503 });
  }
});

/** Titles alone, newest first: about 1,000 tokens. */
const MAX_OFFERED_NOTES = 50;

/** The recent conversation. Without it the question is still answered, on its own. */
async function loadExchanges(sessionHash: string): Promise<Exchange[]> {
  try {
    return recentExchanges(await listChatMessages(sessionHash));
  } catch (err: unknown) {
    console.error('[guide] Failed to load earlier messages:', describeError(err));
    return [];
  }
}

/** Published notes to point to when the question isn't about an app. Only their titles are used. */
async function loadNotes(choice: PortfolioChoice): Promise<OfferedNote[]> {
  try {
    return choice.about.length > 0 ? [] : (await listPublishedNoteCatalog()).slice(0, MAX_OFFERED_NOTES);
  } catch (err: unknown) {
    console.error('[guide] Failed to load the note index:', describeError(err));
    return [];
  }
}

export const POST: RequestHandler = forGuide(async ({ request, platform }) => {
  const askedAt = new Date();
  const asked = readGuideRequest(await request.json().catch(() => null));
  if (!asked) return json({ error: 'Invalid request body' }, { status: 400 });

  // Before the message is counted, so that an outage costs the visitor nothing.
  const content = await getPortfolioContent();
  if (!content) return json({ error: 'The portfolio could not be read' }, { status: 503 });
  const question: GuideQuestion = { ...asked, place: knownPlace(content, asked.place) };
  const { message, place } = question;

  const known = await readGuideSessionHash(request);
  const newToken = known ? null : generateSessionToken();
  const sessionHash = known ?? (await hashGuideToken(newToken as string));
  try {
    const { allowed, limit, resetAt } = await consumeGuideMessage(sessionHash);
    if (!allowed) return json({ error: 'Rate limit exceeded', limit, resetAt }, { status: 429 });
  } catch (err: unknown) {
    console.error('[guide] Failed to count a message:', describeError(err));
    return json({ error: 'Rate limit check failed' }, { status: 503 });
  }

  const { send, askModel } = startReply('guide', platform);
  const save = (answer: string, extras: GuideExtras | null) =>
    saveChatExchange({ sessionHash, question: message, answer, extras, noteSlug: null, askedAt });
  const session = newToken ? [{ session: newToken }] : [];
  /** What follows the text, and what is saved with it. */
  const finishWith = (extras: GuideExtras) => ({
    event: extras.links.length > 0 ? { links: extras.links } : null,
    saved: extras.action || extras.links.length > 0 ? extras : null,
  });

  // --- Small talk and plain commands: no model ---
  const exchanges = await loadExchanges(sessionHash);
  const choice = choosePortfolioText(content, { question: message, place, previous: exchanges });
  const written = answerSmallTalk(content, message) ?? readCommand(content, question, choice.about);
  if (written) {
    const { reply, ...extras } = written;
    const first = [...session, ...(extras.action ? [{ action: extras.action }] : [])];
    const isAlone = extras.action !== null && comesAlone(extras.action);
    const text = checkAnswerLinks(makeFixedStream(isAlone ? '' : reply), createLinkCheck([]));
    const finish = () => ({ ...finishWith(extras), ...(isAlone && { words: reply }) });
    return send(text, { first, finish }, save);
  }

  // --- Everything else: one request to the model ---
  const decided = decideAction(content, message, choice);
  const notes = await loadNotes(choice);
  let action = decided;
  let block: ReturnType<typeof parseBlock> = null;
  const checkLinks = createLinkCheck([]);
  const checkIds = createIdCheck(content, notes);
  const answer = askModel(buildGuideMessages(content, question, { choice, exchanges, notes, action }), {
    isReadable: (soFar) => createLinkCheck([])(readGuideAnswer(soFar).text).trim() !== '',
    // Links go out as buttons, so any in the text lose their address. An id would mean nothing there.
    clean: (stream) =>
      checkAnswerLinks(
        hideGuideBlocks(stream, (raw) => {
          block = parseBlock(raw);
        }),
        (piece, isEnd) => checkLinks(checkIds(piece, isEnd), isEnd),
      ),
  }).then((text) => {
    if (!text || decided) return text;
    action = chooseAction(content, question, choice, block);
    return action ? putBefore({ action }, text) : text;
  });
  return send(
    answer,
    {
      first: [...session, ...(decided ? [{ action: decided }] : [])],
      finish: (text) =>
        finishWith({ action, links: chooseLinks(content, notes, { action, block, answer: text }) }),
    },
    save,
  );
});
