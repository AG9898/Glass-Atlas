import { streamChatCompletion, type ChatMessage } from './ai/openrouter';
import type { createLinkCheck } from './chat-steer';
import { describeError } from './db/describe-error';

// How an answer gets to the visitor, for POST /api/chat and POST /api/guide: the events, what happens
// when the visitor leaves or the model breaks off, and saving. What each of them says is in its route.

/** The longest a finished answer's stream stays open while it is being saved. */
const SAVE_WAIT_MS = 3000;
/** How often to check that the visitor is still there while the model works. */
const VISITOR_CHECK_MS = 500;

/** Which of the two, for the log. */
type Source = 'chat' | 'guide';

function encodeEvent(event: unknown): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

/** The same stream with one event before it, which leaves with the first text. */
export function putBefore(
  event: object,
  answer: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  return answer.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      start: (controller) => controller.enqueue(encodeEvent(event)),
    }),
  );
}

/** Text as one event in the model's own streaming format, which is what the client reads. */
export function encodeText(content: string): Uint8Array {
  return encodeEvent({ choices: [{ delta: { content }, finish_reason: null, index: 0 }] });
}

function encodeDone(): Uint8Array {
  return new TextEncoder().encode('data: [DONE]\n\n');
}

/** A reply that is already written, as a stream like any other. */
export function makeFixedStream(message: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encodeText(message));
      controller.close();
    },
  });
}

/** The answer's text with its links checked, from the first word on. Space before that is dropped. */
export function checkAnswerLinks(
  answer: ReadableStream<Uint8Array>,
  checkLinks: ReturnType<typeof createLinkCheck>,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  let hasStarted = false;
  const send = (text: string, controller: TransformStreamDefaultController<Uint8Array>) => {
    const checked = hasStarted ? text : text.trimStart();
    if (!checked) return;
    hasStarted = true;
    controller.enqueue(encodeText(checked));
  };

  return answer.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      // Every chunk is a whole event, whatever held back the block.
      transform(chunk, controller) {
        send(checkLinks(readAnswerText(decoder.decode(chunk))), controller);
      },
      flush(controller) {
        send(checkLinks('', true), controller);
      },
    }),
  );
}

/** The same stream once its first text has arrived, or null when it ends without any. */
async function waitForText(
  stream: ReadableStream<Uint8Array>,
): Promise<ReadableStream<Uint8Array> | null> {
  const reader = stream.getReader();
  const first = await reader.read();
  if (first.done) return null;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(first.value);
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/** What an answer has besides its text. */
export type Surroundings<Saved> = {
  /** Events that are known before the answer. */
  first: object[];
  /**
   * Called once with the whole answer: the event that follows it, and what to save with it. `words` are
   * saved in place of the answer, for one that has no text of its own.
   */
  finish: (answer: string) => { event: object | null; saved: Saved | null; words?: string };
};

/** Whether the visitor is still there, for one request. */
type Visitor = {
  /** Aborts when they stop the answer or leave. */
  gone: AbortSignal;
  hasLeft: () => boolean;
  leave: () => void;
  /** Call this once the reply is over. */
  stopWatching: () => void;
};

/**
 * Node cancels the reply's stream when the visitor goes, but Bun, which runs the live site, says
 * nothing. What both do is drop the connection's address, so that is checked while the model works.
 */
function watchVisitor(platform: App.Platform | undefined): Visitor {
  const controller = new AbortController();
  const socket = platform?.req?.socket;
  let timer: ReturnType<typeof setInterval> | undefined;

  const stopWatching = () => clearInterval(timer);
  const leave = () => {
    stopWatching();
    controller.abort();
  };
  const hasLeft = () => {
    if (timer && socket?.remoteAddress === undefined) leave();
    return controller.signal.aborted;
  };
  // Without an address to begin with, its absence says nothing.
  if (socket?.remoteAddress !== undefined) timer = setInterval(hasLeft, VISITOR_CHECK_MS);
  return { gone: controller.signal, hasLeft, leave, stopWatching };
}

/**
 * Sends an answer to the visitor. In order: the events in `surroundings.first`, at once; the text as
 * it arrives; the event that `finish` returns, if any; and `[DONE]`. Then it calls `onFinished` and
 * closes. Without `surroundings` there is only text. When `text` turns out to be null, or the answer is
 * cut short, the last event is an `{ error }` instead. An answer that is stopped just ends. Neither
 * gets to `finish` or `onFinished`.
 *
 * Only text events have OpenAI's `choices`, so a client that doesn't know the others reads them as
 * empty text.
 */
function finishAnswer<Saved>(
  text: Promise<ReadableStream<Uint8Array> | null>,
  surroundings: Surroundings<Saved> | null,
  onFinished: (answer: string, saved: Saved | null) => Promise<void>,
  wasCutShort: () => boolean,
  visitor: Visitor,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let sent = '';
  let isCancelled = false; // A cancelled stream is closed already.

  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of surroundings?.first ?? []) controller.enqueue(encodeEvent(event));
    },
    async pull(controller) {
      const close = () => {
        visitor.stopWatching();
        if (!isCancelled) controller.close();
      };

      reader ??= (await text)?.getReader();
      const next = await reader?.read();
      if (visitor.hasLeft()) {
        await reader?.cancel();
        return close();
      }
      if (next && !next.done) {
        sent += decoder.decode(next.value, { stream: true });
        controller.enqueue(next.value);
        return;
      }
      if (!next || wasCutShort()) {
        const message = next ? 'The answer was cut short' : 'The model did not answer';
        controller.enqueue(encodeEvent({ error: { message } }));
        return close();
      }
      const answer = readAnswerText(sent);
      const { event = null, saved = null, words = answer } = surroundings?.finish(answer) ?? {};
      if (event) controller.enqueue(encodeEvent(event));
      controller.enqueue(encodeDone());
      visitor.stopWatching();
      await onFinished(words, saved);
      close();
    },
    async cancel() {
      isCancelled = true;
      visitor.leave();
      await reader?.cancel();
    },
  });
}

/** The answer's text, from the events that carried it. */
export function readAnswerText(events: string): string {
  return events
    .split('\n')
    .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
    .map((line) => {
      const event = JSON.parse(line.slice(6)) as {
        choices?: { delta?: { content?: string } }[];
      };
      return event.choices?.[0]?.delta?.content ?? '';
    })
    .join('');
}

/** Saves a finished answer. A save that fails or hangs never affects the answer. */
async function saveFinishedAnswer(source: Source, save: () => Promise<void>): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    save().catch((err: unknown) => {
      console.error(`[${source}] Failed to save an answer:`, describeError(err));
    }),
    new Promise<void>((resolve) => {
      timeout = setTimeout(resolve, SAVE_WAIT_MS);
    }),
  ]);
  clearTimeout(timeout);
}

/**
 * One reply to a visitor. `askModel` gets the text and `send` sends it. Both know whether the visitor
 * is still there and whether the answer was cut short.
 */
export function startReply(source: Source, platform: App.Platform | undefined) {
  const visitor = watchVisitor(platform);
  let interrupted = false;

  return {
    /** Call this when nothing will be sent after all. */
    stopWatching: visitor.stopWatching,

    /** Every kind of answer goes out through here, so every finished one is saved. */
    send<Saved>(
      text: ReadableStream<Uint8Array> | Promise<ReadableStream<Uint8Array> | null>,
      surroundings: Surroundings<Saved> | null,
      save: (answer: string, saved: Saved | null) => Promise<void>,
    ): Response {
      const onFinished = async (answer: string, saved: Saved | null) => {
        if (answer.trim()) await saveFinishedAnswer(source, () => save(answer, saved));
      };
      const body = finishAnswer(
        Promise.resolve(text),
        surroundings,
        onFinished,
        () => interrupted,
        visitor,
      );
      return new Response(body, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        },
      });
    },

    /**
     * The model's answer as the visitor will read it. Waits for the first text. Null when there will be
     * none, because the model failed or wrote nothing to read, or because the visitor has gone.
     */
    async askModel(
      messages: ChatMessage[],
      {
        isReadable,
        clean,
      }: {
        /** Whether an answer that begins like this has text that gets past `clean`. The model's time runs until then. */
        isReadable: (soFar: string) => boolean;
        /** Takes out what the visitor may not see. `onComplete` says that the text before that is complete. */
        clean: (written: ReadableStream<Uint8Array>, onComplete: () => void) => ReadableStream<Uint8Array>;
      },
    ): Promise<ReadableStream<Uint8Array> | null> {
      let reason = 'it wrote no text';
      const onInterrupted = () => {
        interrupted = true;
      };
      try {
        const written = await streamChatCompletion(messages, onInterrupted, isReadable, visitor.gone);
        const text = await waitForText(
          clean(written, () => {
            interrupted = false;
          }),
        );
        if (text) return text;
      } catch (err: unknown) {
        reason = describeError(err);
      }
      if (!visitor.hasLeft()) console.error(`[${source}] No answer from the model:`, reason);
      interrupted = false;
      return null;
    },
  };
}
