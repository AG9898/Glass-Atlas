import { env } from '$env/dynamic/private';

export const DEFAULT_OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
export const DEFAULT_OPENROUTER_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';
/** Smaller than the default, and usually there with its first word in 1 to 3 seconds. */
export const DEFAULT_OPENROUTER_FALLBACK_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
/** Picks any free model that is available, good or not. Always the last to be asked. */
export const LAST_RESORT_OPENROUTER_MODEL = 'openrouter/free';
/**
 * Asks a model to answer without thinking first. These two think unless told
 * otherwise, and visitors can't see that: on 2026-12-23 the default model had
 * written nothing to read after 150 seconds, against 4 to 8 seconds without.
 * Only sent to models that are known to accept it. OpenRouter refuses it with a
 * 400 for a model that must think, and the free router can pick one of those.
 */
const WITHOUT_THINKING = { reasoning: { effort: 'none' } } as const;
const CAN_SKIP_THINKING: readonly string[] = [
  DEFAULT_OPENROUTER_MODEL,
  DEFAULT_OPENROUTER_FALLBACK_MODEL,
];
export const DEFAULT_OPENROUTER_TIMEOUT_MS = 20_000;
/**
 * Max gap allowed between successive upstream SSE reads once a chat
 * completion stream is open. Some free-tier providers stall mid-response
 * (observed >60s hangs during the CHAT-07E audit) instead of failing fast, so
 * this bounds how long we wait before treating the stream as stalled.
 */
export const DEFAULT_OPENROUTER_STREAM_STALL_TIMEOUT_MS = 15_000;
/**
 * How long the last model to be asked may take from the request to the first
 * text a visitor can read. The stall timeout can't limit this, because keep-alive
 * lines and hidden reasoning restart it. Without thinking, first texts from the
 * default model took 2.7 to 28.9 seconds on 2026-12-23, when the free service was
 * slow. After the last model there is only an error to show, so it gets the most time.
 */
export const DEFAULT_OPENROUTER_FIRST_TEXT_TIMEOUT_MS = 30_000;
/**
 * The same limit for a model that has another one behind it. On that slow evening
 * about half of the default model's answers had begun by then. With three models at most, the longest wait is 12 + 12 + 30
 * seconds, so the last resort always has its full time within a minute.
 */
export const DEFAULT_OPENROUTER_QUICK_FIRST_TEXT_TIMEOUT_MS = 12_000;
/** How long a model that failed is left out. */
export const MODEL_FAILURE_MEMORY_MS = 5 * 60_000;
/**
 * How long an answer that has started may go without more text. Like the limit
 * above, it is there because keep-alive lines and hidden reasoning restart the
 * stall timeout. It is longer than that one, so a model that stops to think
 * halfway isn't cut off. The hidden block after an answer counts as text: a slow
 * model can take longer than this to write one.
 */
export const DEFAULT_OPENROUTER_NEXT_TEXT_TIMEOUT_MS = 30_000;

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

type ChatCompletionRequest = {
  apiKey: string;
  baseUrl: string;
  model: string;
  messages: ChatMessage[];
};

class RetryableOpenRouterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RetryableOpenRouterError';
  }
}

/** Thrown internally when an upstream SSE stream goes quiet for too long. */
class StreamStallError extends Error {
  constructor(ms: number) {
    super(`OpenRouter stream received no data for ${ms}ms.`);
    this.name = 'StreamStallError';
  }
}

/** Nobody is waiting for the answer any more. Not a failure, so it isn't logged or retried. */
class StoppedError extends Error {
  constructor() {
    super('The answer was stopped.');
    this.name = 'StoppedError';
  }
}

type ModelAttemptOutcome =
  | { ok: true; stream: ReadableStream<Uint8Array> }
  | { ok: false; detail: string };

type SseParsedEvent =
  | { type: 'content'; content: string; index: number }
  | { type: 'error'; message: string }
  | { type: 'done' }
  | { type: 'other' };

/** Another model may still answer. A 404 means that nobody offers this one any more, or for now. */
function isRetryableStatus(status: number): boolean {
  return status === 404 || status === 408 || status === 429 || status >= 500;
}

/**
 * Why a provider refused a request, for errors and logs. The full reply can
 * quote the visitor's message (moderation refusals do), so only the error's
 * own message is kept.
 */
export async function readProviderError(response: Response): Promise<string> {
  const body = await response.text().catch(() => '');
  try {
    const { error } = Object(JSON.parse(body)) as { error?: unknown };
    return providerErrorMessage(error);
  } catch {
    return body.slice(0, 200);
  }
}

function providerErrorMessage(error: unknown): string {
  const { message } = Object(error) as { message?: unknown };
  return typeof message === 'string' ? message : 'no reason given';
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function makeVisibleContentChunk(content: string, index: number): string {
  return JSON.stringify({
    choices: [{ delta: { content }, finish_reason: null, index }],
  });
}

function encodeDataLine(payload: string): Uint8Array {
  return new TextEncoder().encode(`data: ${payload}\n\n`);
}

function encodeDoneLine(): Uint8Array {
  return new TextEncoder().encode('data: [DONE]\n\n');
}

function extractVisibleContent(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) return '';

  const firstChoice = (payload as { choices?: unknown[] }).choices?.[0];
  if (typeof firstChoice !== 'object' || firstChoice === null) return '';

  const delta = (firstChoice as { delta?: unknown }).delta;
  if (typeof delta !== 'object' || delta === null) return '';

  const content = (delta as { content?: unknown }).content;
  if (typeof content === 'string') return content;

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part !== 'object' || part === null) return '';
        return typeof (part as { text?: unknown }).text === 'string'
          ? (part as { text: string }).text
          : '';
      })
      .join('');
  }

  return '';
}

/**
 * Parses a single SSE `data:` payload (already stripped of the `data:`
 * prefix). Distinguishes visible content deltas, in-band `{ "error": ... }`
 * events (OpenRouter can return these on an HTTP 200 stream), the `[DONE]`
 * sentinel, and everything else (reasoning-only deltas, role announcements).
 */
function parseSseData(data: string): SseParsedEvent {
  if (data === '[DONE]') return { type: 'done' };

  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return { type: 'other' };
  }

  if (typeof payload === 'object' && payload !== null && 'error' in payload) {
    return { type: 'error', message: providerErrorMessage(payload.error) };
  }

  const content = extractVisibleContent(payload);
  if (content) {
    const firstChoice = (payload as { choices?: Array<{ index?: unknown }> }).choices?.[0];
    const index = typeof firstChoice?.index === 'number' ? firstChoice.index : 0;
    return { type: 'content', content, index };
  }

  return { type: 'other' };
}

function raceWithStallTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new StreamStallError(ms)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Settles as `promise` does, or rejects with the signal's reason if that aborts first. */
function orAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/**
 * Reads raw SSE bytes off `reader` and yields each `data:` payload (with the
 * prefix stripped), applying an inactivity timeout to every individual read
 * so a stalled upstream connection surfaces as a `StreamStallError` instead
 * of hanging indefinitely. Aborting `signal` ends a waiting read as well.
 */
async function* iterateSseDataPayloads(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  stallTimeoutMs: number,
  signal: AbortSignal,
): AsyncGenerator<string, void, void> {
  const decoder = new TextDecoder();
  let buffered = '';

  function drainLines(): string[] {
    const lines: string[] = [];
    while (true) {
      const newlineIndex = buffered.indexOf('\n');
      if (newlineIndex === -1) return lines;
      lines.push(buffered.slice(0, newlineIndex).replace(/\r$/, ''));
      buffered = buffered.slice(newlineIndex + 1);
    }
  }

  try {
    while (true) {
      const result = await orAborted(raceWithStallTimeout(reader.read(), stallTimeoutMs), signal);

      if (result.done) {
        const tail = buffered.trim();
        buffered = '';
        if (tail.startsWith('data:')) {
          const data = tail.slice(5).trimStart();
          if (data) yield data;
        }
        return;
      }

      buffered += decoder.decode(result.value, { stream: true });
      for (const line of drainLines()) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trimStart();
        if (data) yield data;
      }
    }
  } finally {
    // Not awaited: a slow cancel would add to the wait that has just ended.
    void reader.cancel().catch(() => {});
  }
}

/**
 * Builds the live pass-through stream once a model attempt has produced
 * readable text. `primedChunks` are the already-encoded SSE bytes up to and
 * including it; `events` is the still-open async generator of remaining
 * upstream payloads.
 *
 * Any failure encountered from this point on (in-band error, upstream
 * closing early, or a stall) is logged and closes the stream gracefully with
 * a `[DONE]` sentinel — content has already reached the client, so a
 * fallback retry would duplicate/garble the answer instead of fixing it.
 * `onInterrupted` is then called before the close, because nothing in the
 * stream itself says that the answer was cut short.
 *
 * Aborting `request` ends the stream in the same way.
 */
function makeLiveStream(
  primedChunks: Uint8Array[],
  events: AsyncGenerator<string, void, void>,
  onInterrupted: () => void,
  request: AbortController,
): ReadableStream<Uint8Array> {
  let primedIndex = 0;
  let msWithoutText = 0;

  /**
   * The next payload with text in it, or whatever else ends the answer. Only
   * the time spent waiting for the model counts, not the time a slow visitor
   * takes to read.
   */
  async function nextPayload(): Promise<IteratorResult<string, void>> {
    const startedAt = Date.now();
    const timer = setTimeout(
      () =>
        request.abort(
          new Error(
            `OpenRouter sent no more text for ${DEFAULT_OPENROUTER_NEXT_TEXT_TIMEOUT_MS}ms.`,
          ),
        ),
      DEFAULT_OPENROUTER_NEXT_TEXT_TIMEOUT_MS - msWithoutText,
    );
    try {
      return await events.next();
    } finally {
      clearTimeout(timer);
      msWithoutText += Date.now() - startedAt;
    }
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (primedIndex < primedChunks.length) {
        controller.enqueue(primedChunks[primedIndex]);
        primedIndex += 1;
        return;
      }

      while (true) {
        let next: IteratorResult<string, void>;
        try {
          next = await nextPayload();
        } catch (error) {
          if (!(error instanceof StoppedError)) {
            console.error(
              '[openrouter] Stream interrupted after visible content had already started:',
              describeError(error),
            );
          }
          onInterrupted();
          controller.enqueue(encodeDoneLine());
          controller.close();
          return;
        }

        if (next.done) {
          console.error('[openrouter] Stream closed before the answer was finished.');
          onInterrupted();
          controller.enqueue(encodeDoneLine());
          controller.close();
          return;
        }

        const parsed = parseSseData(next.value);

        if (parsed.type === 'error') {
          console.error(
            '[openrouter] In-band error after visible content had already started:',
            parsed.message,
          );
          onInterrupted();
          controller.enqueue(encodeDoneLine());
          controller.close();
          return;
        }

        if (parsed.type === 'done') {
          controller.enqueue(encodeDoneLine());
          controller.close();
          return;
        }

        if (parsed.type === 'content') {
          if (parsed.content.trim()) msWithoutText = 0;
          controller.enqueue(encodeDataLine(makeVisibleContentChunk(parsed.content, parsed.index)));
          return;
        }

        // 'other' (e.g. a reasoning-only delta) — keep pumping without
        // enqueueing so the consumer's read() doesn't resolve with nothing.
      }
    },
    async cancel() {
      // Ends a read that is still waiting, and with it the request. Without this
      // the model would go on until it next sent something.
      request.abort(new StoppedError());
      try {
        await events.return?.(undefined);
      } catch {
        // Best-effort cleanup — the consumer is already gone.
      }
    },
  });
}

/** Sends the request. Aborting `controller` cancels it, up to the end of the answer. */
async function performHttpFetch(
  { apiKey, baseUrl, model, messages }: ChatCompletionRequest,
  controller: AbortController,
): Promise<Response> {
  const timeout = setTimeout(() => {
    controller.abort(
      new RetryableOpenRouterError(
        `OpenRouter chat request timed out after ${DEFAULT_OPENROUTER_TIMEOUT_MS}ms.`,
      ),
    );
  }, DEFAULT_OPENROUTER_TIMEOUT_MS);

  let response: Response;
  try {
    const request = fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        ...(CAN_SKIP_THINKING.includes(model) ? WITHOUT_THINKING : {}),
      }),
      signal: controller.signal,
    });
    response = await orAborted(request, controller.signal);
  } catch (error: unknown) {
    if (error instanceof RetryableOpenRouterError) throw error;
    throw new RetryableOpenRouterError(`OpenRouter chat request failed: ${describeError(error)}`);
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const detail = await orAborted(readProviderError(response), controller.signal);
    const message = `OpenRouter chat request failed with ${response.status}: ${detail}`;
    if (isRetryableStatus(response.status)) {
      throw new RetryableOpenRouterError(message);
    }
    throw new Error(message);
  }

  if (!response.body) {
    throw new Error('OpenRouter chat response has no body.');
  }

  return response;
}

/**
 * Attempts a single model's chat completion stream and classifies the
 * outcome:
 *  - `ok: true` once `isReadable` accepts the text so far (the returned
 *    stream starts with that text and continues live from there).
 *  - `ok: false` for HTTP-level retryable failures (network error, timeout,
 *    404/408/429/5xx), an in-band SSE `error` event arriving before any
 *    readable text, a stream that completes without any, a stall, or no
 *    readable text within its time from the request, whatever else has arrived.
 *    All of these are safe to retry with a different model, since nothing has
 *    been forwarded to the client yet.
 *
 * Non-retryable HTTP failures (bad request, missing response body) are
 * thrown directly and propagate without a fallback attempt, matching the
 * pre-existing connect-level behavior.
 */
async function attemptModelStream({
  apiKey,
  baseUrl,
  model,
  messages,
  stallTimeoutMs,
  onInterrupted,
  isReadable,
  controller,
}: ChatCompletionRequest & {
  stallTimeoutMs: number;
  onInterrupted: () => void;
  isReadable: (text: string) => boolean;
  controller: AbortController;
}): Promise<ModelAttemptOutcome> {
  let response: Response;
  try {
    response = await performHttpFetch({ apiKey, baseUrl, model, messages }, controller);
  } catch (error) {
    if (error instanceof RetryableOpenRouterError) {
      return { ok: false, detail: error.message };
    }
    throw error;
  }

  const reader = response.body!.getReader();
  const events = iterateSseDataPayloads(reader, stallTimeoutMs, controller.signal);
  const primedChunks: Uint8Array[] = [];
  let text = '';

  while (true) {
    let next: IteratorResult<string, void>;
    try {
      next = await events.next();
    } catch (error) {
      const detail =
        error instanceof StreamStallError || error instanceof RetryableOpenRouterError
          ? error.message
          : `OpenRouter stream read failed: ${describeError(error)}`;
      return { ok: false, detail };
    }

    if (next.done) {
      return { ok: false, detail: 'OpenRouter stream completed with no visible content.' };
    }

    const parsed = parseSseData(next.value);

    if (parsed.type === 'error') {
      return { ok: false, detail: `OpenRouter in-band error: ${parsed.message}` };
    }

    if (parsed.type === 'done') {
      return { ok: false, detail: 'OpenRouter stream completed with no visible content.' };
    }

    if (parsed.type === 'content') {
      primedChunks.push(encodeDataLine(makeVisibleContentChunk(parsed.content, parsed.index)));
      text += parsed.content;
      if (isReadable(text)) {
        return { ok: true, stream: makeLiveStream(primedChunks, events, onInterrupted, controller) };
      }
    }

    // Nothing to read yet, or 'other' (e.g. reasoning-only delta or role
    // announcement) — keep reading.
  }
}

/**
 * Runs `attempt`, aborting its controller if it takes too long to find readable
 * text, or if `stop` aborts at any time up to the end of the answer.
 */
async function withFirstTextLimit(
  limitMs: number,
  attempt: (controller: AbortController) => Promise<ModelAttemptOutcome>,
  stop: AbortSignal | undefined,
): Promise<ModelAttemptOutcome> {
  const controller = new AbortController();
  stop?.addEventListener('abort', () => controller.abort(new StoppedError()), { once: true });
  const timer = setTimeout(() => {
    controller.abort(
      new RetryableOpenRouterError(
        `OpenRouter sent no readable text within ${limitMs}ms.`,
      ),
    );
  }, limitMs);
  try {
    return await attempt(controller);
  } finally {
    clearTimeout(timer); // From here the limits in makeLiveStream() and the stall timeout apply.
  }
}

/** When each model last failed before any readable text. Kept by this server only, until it restarts. */
const failedAt = new Map<string, number>();

/** For tests, which would otherwise pass their failures on to each other. */
export function forgetModelFailures(): void {
  failedAt.clear();
}

/**
 * The models for one question, in order and each only once. One that failed in the
 * last MODEL_FAILURE_MEMORY_MS is left out, which saves the visitor the wait and
 * the account a request. When the first two have both failed, all are asked as
 * usual: the last resort is too weak to be left on its own after a passing error.
 */
function modelsToAsk(): string[] {
  const models = [
    ...new Set([
      env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL,
      env.OPENROUTER_FALLBACK_MODEL || DEFAULT_OPENROUTER_FALLBACK_MODEL,
      LAST_RESORT_OPENROUTER_MODEL,
    ]),
  ];
  const hasFailed = (model: string) =>
    Date.now() - (failedAt.get(model) ?? -Infinity) < MODEL_FAILURE_MEMORY_MS;
  return models.slice(0, 2).every(hasFailed) ? models : models.filter((model) => !hasFailed(model));
}

/**
 * Sends a streaming chat completion request to OpenRouter's OpenAI-compatible
 * endpoint and returns a ReadableStream of raw SSE bytes.
 *
 * Uses native fetch — not the OpenAI SDK — to keep the bundle minimal and
 * allow the response body to be piped directly to the caller.
 *
 * Asks the models from modelsToAsk() in turn. The next one is asked when a model
 * fails at the HTTP/network level with a retryable status, times out, returns an
 * in-band SSE error event before any readable text, completes without any,
 * stalls, or has sent none when its time is up. If all fail, throws an Error
 * with every reason so the caller's existing error handling (never an empty 200
 * SSE stream) takes over.
 *
 * `onInterrupted` is called if the answer is cut short after it has started.
 * `isReadable` says whether an answer that begins with `text` has anything to
 * show yet, for a caller that holds some of the model's text back.
 * Aborting `stop` cancels the request to the model, whether or not the answer
 * has started. Before it has, that also rejects, without asking another model.
 */
export async function streamChatCompletion(
  messages: ChatMessage[],
  onInterrupted: () => void = () => {},
  isReadable: (text: string) => boolean = (text) => text.trim() !== '',
  stop?: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const apiKey = env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY is not configured.');
  }

  const baseUrl = (env.OPENROUTER_BASE_URL || DEFAULT_OPENROUTER_BASE_URL).replace(/\/+$/, '');
  const models = modelsToAsk();

  const attempt = async (model: string, isLast: boolean) => {
    if (stop?.aborted) throw new StoppedError();
    const outcome = await withFirstTextLimit(
      isLast ? DEFAULT_OPENROUTER_FIRST_TEXT_TIMEOUT_MS : DEFAULT_OPENROUTER_QUICK_FIRST_TEXT_TIMEOUT_MS,
      (controller) =>
        attemptModelStream({
          apiKey,
          baseUrl,
          model,
          messages,
          stallTimeoutMs: DEFAULT_OPENROUTER_STREAM_STALL_TIMEOUT_MS,
          onInterrupted,
          isReadable,
          controller,
        }),
      stop,
    );
    if (!outcome.ok && stop?.aborted) throw new StoppedError();
    return outcome;
  };

  const failures: string[] = [];
  for (const [i, model] of models.entries()) {
    const isLast = i === models.length - 1;
    const outcome = await attempt(model, isLast);
    if (outcome.ok) {
      failedAt.delete(model);
      return outcome.stream;
    }
    failedAt.set(model, Date.now());
    failures.push(`${model}: ${outcome.detail}`);
    // Logged because a model that is gone for good otherwise shows only in slower, weaker answers.
    if (!isLast) console.warn(`[openrouter] Asking the next model, because ${model} failed:`, outcome.detail);
  }

  const message = `OpenRouter chat request failed. ${failures.join(' ')}`;
  console.error('[openrouter] No model answered:', message);
  throw new Error(message);
}
