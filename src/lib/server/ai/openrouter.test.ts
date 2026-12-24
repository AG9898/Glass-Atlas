import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const envMock = vi.hoisted(() => ({
  OPENROUTER_API_KEY: 'test-key',
  OPENROUTER_BASE_URL: 'https://openrouter.test/api/v1/',
  OPENROUTER_MODEL: 'test-model',
  OPENROUTER_FALLBACK_MODEL: 'fallback-model',
}));

vi.mock('$env/dynamic/private', () => ({
  env: envMock,
}));

import {
  DEFAULT_OPENROUTER_FALLBACK_MODEL,
  DEFAULT_OPENROUTER_FIRST_TEXT_TIMEOUT_MS,
  DEFAULT_OPENROUTER_MODEL,
  DEFAULT_OPENROUTER_NEXT_TEXT_TIMEOUT_MS,
  DEFAULT_OPENROUTER_QUICK_FIRST_TEXT_TIMEOUT_MS,
  DEFAULT_OPENROUTER_STREAM_STALL_TIMEOUT_MS,
  DEFAULT_OPENROUTER_TIMEOUT_MS,
  forgetModelFailures,
  LAST_RESORT_OPENROUTER_MODEL,
  MODEL_FAILURE_MEMORY_MS,
  streamChatCompletion,
} from './openrouter';

/** A stream whose reads never resolve — simulates a stalled upstream connection. */
function makeHangingStream(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    pull() {
      return new Promise(() => {
        // never resolves
      });
    },
  });
}

const delta = (fields: Record<string, string>) =>
  `data: ${JSON.stringify({ choices: [{ delta: fields, finish_reason: null, index: 0 }] })}\n\n`;

/** A reply that sends one of `lines` every `everyMs`, and the last one forever. Null is silence. */
function makeTricklingReply(everyMs: number, ...lines: (string | null)[]) {
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      await new Promise((resolve) => setTimeout(resolve, everyMs));
      const line = lines.length > 1 ? lines.shift() : lines[0];
      if (typeof line !== 'string') return new Promise<void>(() => {});
      if (!cancel.mock.calls.length) controller.enqueue(new TextEncoder().encode(line));
    },
    cancel,
  });
  return { response: new Response(stream), cancel };
}

function makeSseStream(dataLines: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of dataLines) {
        controller.enqueue(encoder.encode(`data: ${line}\n\n`));
      }
      controller.close();
    },
  });
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let raw = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    raw += decoder.decode(value, { stream: true });
  }

  return raw;
}

function getRequestBody(fetchMock: ReturnType<typeof vi.fn>, callIndex: number): unknown {
  const init = fetchMock.mock.calls[callIndex]?.[1] as RequestInit | undefined;
  if (typeof init?.body !== 'string') return null;
  return JSON.parse(init.body) as unknown;
}

describe('streamChatCompletion', () => {
  beforeEach(() => {
    envMock.OPENROUTER_API_KEY = 'test-key';
    envMock.OPENROUTER_BASE_URL = 'https://openrouter.test/api/v1/';
    envMock.OPENROUTER_MODEL = 'test-model';
    envMock.OPENROUTER_FALLBACK_MODEL = 'fallback-model';
    vi.unstubAllGlobals();
    forgetModelFailures();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends a streaming request to the OpenRouter chat completions endpoint', async () => {
    const stream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { content: 'hi' }, index: 0 }] }),
      '[DONE]',
    ]);
    const fetchMock = vi.fn(async () => new Response(stream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const messages = [
      { role: 'system' as const, content: 'You are helpful.' },
      { role: 'user' as const, content: 'Hello' },
    ];

    const result = await streamChatCompletion(messages);

    expect(result).toBeInstanceOf(ReadableStream);
    expect(fetchMock).toHaveBeenCalledWith('https://openrouter.test/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-key',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'test-model',
        messages,
        stream: true,
      }),
      signal: expect.any(AbortSignal),
    });
  });

  it('rejects when OPENROUTER_API_KEY is missing', async () => {
    envMock.OPENROUTER_API_KEY = '';

    await expect(
      streamChatCompletion([{ role: 'user', content: 'Hello' }]),
    ).rejects.toThrow('OPENROUTER_API_KEY is not configured.');
  });

  it('rejects on non-retryable non-OK HTTP responses without fallback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('bad request', { status: 400 })),
    );

    await expect(
      streamChatCompletion([{ role: 'user', content: 'Hello' }]),
    ).rejects.toThrow('OpenRouter chat request failed with 400: bad request');
  });

  it("keeps only the provider's own message, because the full reply can quote the visitor", async () => {
    const refusal = {
      error: { code: 403, message: 'Input was flagged', metadata: { flagged_input: 'private words' } },
    };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(refusal, { status: 403 })));

    await expect(
      streamChatCompletion([{ role: 'user', content: 'private words' }]),
    ).rejects.toThrow(/^OpenRouter chat request failed with 403: Input was flagged$/);
  });

  it('rejects when the response body is null', async () => {
    const mockResponse = new Response(null, { status: 200 });
    vi.stubGlobal('fetch', vi.fn(async () => mockResponse));

    await expect(
      streamChatCompletion([{ role: 'user', content: 'Hello' }]),
    ).rejects.toThrow('OpenRouter chat response has no body.');
  });

  it('falls back to default base URL when OPENROUTER_BASE_URL is not set', async () => {
    envMock.OPENROUTER_BASE_URL = '';
    const stream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { content: 'hi' }, index: 0 }] }),
      '[DONE]',
    ]);
    const fetchMock = vi.fn(async () => new Response(stream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await streamChatCompletion([{ role: 'user', content: 'Hello' }]);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('openrouter.ai/api/v1/chat/completions'),
      expect.anything(),
    );
  });

  it('asks Nemotron 3 Ultra, then Nemotron 3.5 Super, then the free router', async () => {
    envMock.OPENROUTER_MODEL = '';
    envMock.OPENROUTER_FALLBACK_MODEL = '';
    const stream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { content: 'fallback answer' }, index: 0 }] }),
      '[DONE]',
    ]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(new Response('broken', { status: 500 }))
      .mockResolvedValueOnce(new Response(stream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await streamChatCompletion([{ role: 'user', content: 'Hello' }]);
    await readStream(result);

    expect(getRequestBody(fetchMock, 0)).toMatchObject({
      model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    });
    expect(getRequestBody(fetchMock, 1)).toMatchObject({ model: 'nvidia/nemotron-3.5-super-vl:free' });
    expect(getRequestBody(fetchMock, 2)).toMatchObject({ model: 'openrouter/free' });
  });

  it('turns thinking off only for models that are known to accept that', async () => {
    const ask = async (primary: string, fallback: string) => {
      forgetModelFailures();
      envMock.OPENROUTER_MODEL = primary;
      envMock.OPENROUTER_FALLBACK_MODEL = fallback;
      const answer = makeSseStream([JSON.stringify({ choices: [{ delta: { content: 'hi' } }] }), '[DONE]']);
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
        .mockResolvedValueOnce(new Response(answer));
      vi.stubGlobal('fetch', fetchMock);
      await readStream(await streamChatCompletion([{ role: 'user', content: 'Hello' }]));
      return [0, 1].map((call) => getRequestBody(fetchMock, call));
    };

    const [byDefault, fallback] = await ask('', '');
    expect(byDefault).toMatchObject({ reasoning: { effort: 'none' } });
    expect(fallback).toMatchObject({ reasoning: { effort: 'none' } });

    const [, router] = await ask('', LAST_RESORT_OPENROUTER_MODEL);
    expect(router).toMatchObject({ model: 'openrouter/free' });
    expect(router).not.toHaveProperty('reasoning');

    const [chosen, defaultAsFallback] = await ask('test-model', DEFAULT_OPENROUTER_MODEL);
    expect(chosen).not.toHaveProperty('reasoning');
    expect(defaultAsFallback).toMatchObject({ reasoning: { effort: 'none' } });
  });

  it('uses the fallback model after a primary rate-limit response', async () => {
    const stream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { content: 'fallback answer' }, index: 0 }] }),
      '[DONE]',
    ]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(new Response(stream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await streamChatCompletion([{ role: 'user', content: 'Hello' }]);
    const raw = await readStream(result);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getRequestBody(fetchMock, 0)).toMatchObject({ model: 'test-model' });
    expect(getRequestBody(fetchMock, 1)).toMatchObject({ model: 'fallback-model' });
    expect(raw).toContain('fallback answer');
  });

  it('uses the fallback model, and logs why, when nobody offers the primary one', async () => {
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    const answer = makeSseStream([JSON.stringify({ choices: [{ delta: { content: 'fallback answer' } }] }), '[DONE]']);
    const gone = { error: { code: 404, message: 'Provider returned error' } };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(gone, { status: 404 }))
      .mockResolvedValueOnce(new Response(answer));
    vi.stubGlobal('fetch', fetchMock);

    const raw = await readStream(await streamChatCompletion([{ role: 'user', content: 'private words' }]));

    expect(raw).toContain('fallback answer');
    expect(getRequestBody(fetchMock, 1)).toMatchObject({ model: 'fallback-model' });
    expect(warn.mock.calls).toEqual([
      ['[openrouter] Asking the next model, because test-model failed:', 'OpenRouter chat request failed with 404: Provider returned error'],
    ]);
  });

  it('uses the fallback model after a primary temporary provider failure', async () => {
    const stream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { content: 'fallback answer' }, index: 0 }] }),
      '[DONE]',
    ]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('provider unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response(stream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await streamChatCompletion([{ role: 'user', content: 'Hello' }]);
    const raw = await readStream(result);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(raw).toContain('fallback answer');
  });

  it('rejects with every reason when all three fail', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('primary down', { status: 502 }))
        .mockResolvedValueOnce(new Response('fallback down', { status: 503 }))
        .mockResolvedValueOnce(new Response('router down', { status: 429 })),
    );

    await expect(
      streamChatCompletion([{ role: 'user', content: 'Hello' }]),
    ).rejects.toThrow(
      'OpenRouter chat request failed. test-model: OpenRouter chat request failed with 502: primary down fallback-model: OpenRouter chat request failed with 503: fallback down openrouter/free: OpenRouter chat request failed with 429: router down',
    );
  });

  it('uses the fallback model after the primary request times out', async () => {
    vi.useFakeTimers();
    const stream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { content: 'fallback answer' }, index: 0 }] }),
      '[DONE]',
    ]);
    const fetchMock = vi.fn((_: string, initArg: RequestInit | undefined) => {
      if (fetchMock.mock.calls.length === 1) {
        return new Promise<Response>((_, reject) => {
          initArg?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        });
      }

      return Promise.resolve(new Response(stream, { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = streamChatCompletion([{ role: 'user', content: 'Hello' }]);
    await vi.advanceTimersByTimeAsync(DEFAULT_OPENROUTER_TIMEOUT_MS);
    const result = await resultPromise;
    const raw = await readStream(result);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getRequestBody(fetchMock, 1)).toMatchObject({ model: 'fallback-model' });
    expect(raw).toContain('fallback answer');
  });

  it('filters reasoning-only deltas while preserving visible delta.content text', async () => {
    const stream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { reasoning: 'hidden reasoning' }, index: 0 }] }),
      JSON.stringify({ choices: [{ delta: { content: 'visible answer' }, index: 0 }] }),
      JSON.stringify({
        choices: [{ delta: { reasoning: 'more hidden reasoning', content: ' still visible' }, index: 0 }],
      }),
      '[DONE]',
    ]);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, { status: 200 })));

    const result = await streamChatCompletion([{ role: 'user', content: 'Hello' }]);
    const raw = await readStream(result);

    expect(raw).toContain('visible answer');
    expect(raw).toContain(' still visible');
    expect(raw).toContain('[DONE]');
    expect(raw).not.toContain('hidden reasoning');
    expect(raw).not.toContain('more hidden reasoning');
  });

  it('retries with the fallback model when the primary stream returns an in-band SSE error event', async () => {
    const errorStream = makeSseStream([
      JSON.stringify({ error: { code: 502, message: 'Upstream error from Nvidia: ResourceExhausted' } }),
    ]);
    const fallbackStream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { content: 'fallback answer' }, index: 0 }] }),
      '[DONE]',
    ]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(errorStream, { status: 200 }))
      .mockResolvedValueOnce(new Response(fallbackStream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await streamChatCompletion([{ role: 'user', content: 'Hello' }]);
    const raw = await readStream(result);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getRequestBody(fetchMock, 1)).toMatchObject({ model: 'fallback-model' });
    expect(raw).toContain('fallback answer');
    errorSpy.mockRestore();
  });

  it('retries with the fallback model when the primary stream completes with zero visible content', async () => {
    const emptyStream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { reasoning: 'thinking only' }, index: 0 }] }),
      '[DONE]',
    ]);
    const fallbackStream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { content: 'fallback answer' }, index: 0 }] }),
      '[DONE]',
    ]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(emptyStream, { status: 200 }))
      .mockResolvedValueOnce(new Response(fallbackStream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await streamChatCompletion([{ role: 'user', content: 'Hello' }]);
    const raw = await readStream(result);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getRequestBody(fetchMock, 1)).toMatchObject({ model: 'fallback-model' });
    expect(raw).toContain('fallback answer');
  });

  it('gives up on the last model after 15 seconds of silence', async () => {
    vi.useFakeTimers();
    envMock.OPENROUTER_MODEL = envMock.OPENROUTER_FALLBACK_MODEL = LAST_RESORT_OPENROUTER_MODEL;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi.fn(async () => new Response(makeHangingStream()));
    vi.stubGlobal('fetch', fetchMock);

    let failure: unknown;
    streamChatCompletion([{ role: 'user', content: 'Hello' }]).catch((error: unknown) => (failure = error));
    await vi.advanceTimersByTimeAsync(DEFAULT_OPENROUTER_STREAM_STALL_TIMEOUT_MS - 1);
    expect(failure).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(String(failure)).toContain('received no data for 15000ms');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it('closes the stream gracefully instead of retrying when an in-band error arrives after content already streamed', async () => {
    const stream = makeSseStream([
      JSON.stringify({ choices: [{ delta: { content: 'partial answer' }, index: 0 }] }),
      JSON.stringify({ error: { code: 502, message: 'Upstream error from Nvidia: ResourceExhausted' } }),
    ]);
    const fetchMock = vi.fn(async () => new Response(stream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await streamChatCompletion([{ role: 'user', content: 'Hello' }]);
    const raw = await readStream(result);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(raw).toContain('partial answer');
    expect(raw).toContain('[DONE]');
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('logs provider detail and rejects when every stream fails', async () => {
    const primaryError = makeSseStream([
      JSON.stringify({ error: { code: 502, message: 'Upstream error from Nvidia: ResourceExhausted' } }),
    ]);
    const fallbackError = makeSseStream([
      JSON.stringify({ choices: [{ delta: { reasoning: 'thinking only' }, index: 0 }] }),
      '[DONE]',
    ]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(primaryError, { status: 200 }))
      .mockResolvedValueOnce(new Response(fallbackError, { status: 200 }))
      .mockResolvedValueOnce(new Response(makeSseStream(['[DONE]'])));
    vi.stubGlobal('fetch', fetchMock);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(streamChatCompletion([{ role: 'user', content: 'Hello' }])).rejects.toThrow(
      /failed\. test-model: OpenRouter in-band error: .* fallback-model: OpenRouter stream completed with no visible content\. openrouter\/free: /,
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(errorSpy).toHaveBeenCalledWith(
      '[openrouter] No model answered:',
      expect.stringContaining('OpenRouter in-band error'),
    );
    errorSpy.mockRestore();
  });

  describe('the limit on the wait for the first text', () => {
    const LIMIT = DEFAULT_OPENROUTER_QUICK_FIRST_TEXT_TIMEOUT_MS;
    const LAST_LIMIT = DEFAULT_OPENROUTER_FIRST_TEXT_TIMEOUT_MS;
    const question = [{ role: 'user' as const, content: 'private words' }];
    const answer = () => new Response(`${delta({ content: 'fallback answer' })}data: [DONE]\n\n`);

    let errors: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      vi.useFakeTimers();
      errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
      expect(JSON.stringify(errors.mock.calls)).not.toMatch(/private words|hidden thought/);
      errors.mockRestore();
    });

    const stubFetch = (...replies: (() => Response | Promise<Response>)[]) => {
      const fetchMock = vi.fn();
      for (const reply of replies) fetchMock.mockImplementationOnce(async () => reply());
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    };
    const signalOf = (fetchMock: ReturnType<typeof vi.fn>, call: number) =>
      (fetchMock.mock.calls[call][1] as RequestInit).signal!;

    it.each([
      ['keep-alive lines', ': OPENROUTER PROCESSING\n\n'],
      ['blank data', 'data: \n\n'],
      ['hidden reasoning', delta({ content: '', reasoning: 'hidden thought' })],
      ['white space', delta({ content: '\n' })],
    ])('gives up on a model that keeps sending only %s, and asks the next one', async (_name, line) => {
      const primary = makeTricklingReply(4000, line);
      const fetchMock = stubFetch(() => primary.response, answer);

      const result = streamChatCompletion(question);
      await vi.advanceTimersByTimeAsync(LIMIT - 1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(primary.cancel).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      expect(primary.cancel).toHaveBeenCalledTimes(1);
      expect(signalOf(fetchMock, 0).aborted).toBe(true);
      expect(await readStream(await result)).toBe(await answer().text());
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(getRequestBody(fetchMock, 1)).toMatchObject({ model: 'fallback-model' });
      expect(signalOf(fetchMock, 1).aborted).toBe(false);
    });

    it('counts the time before the response as well', async () => {
      const primary = makeTricklingReply(4000, ': OPENROUTER PROCESSING\n\n');
      const slowToRespond = async () => {
        await new Promise((resolve) => setTimeout(resolve, LIMIT - 1000));
        return primary.response;
      };
      const fetchMock = stubFetch(slowToRespond, answer);

      const result = streamChatCompletion(question);
      await vi.advanceTimersByTimeAsync(LIMIT - 1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);

      expect(primary.cancel).toHaveBeenCalledTimes(1);
      expect(await readStream(await result)).toContain('fallback answer');
    });

    it('does not wait longer for the text of an error', async () => {
      const fetchMock = stubFetch(() => new Response(makeHangingStream(), { status: 429 }), answer);

      const result = streamChatCompletion(question);
      await vi.advanceTimersByTimeAsync(LIMIT);

      expect(await readStream(await result)).toContain('fallback answer');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('gives the last model longer, within a minute for all three, then fails', async () => {
      const replies = [1, 2, 3].map(() => makeTricklingReply(4000, delta({ reasoning: 'hidden thought' })));
      const fetchMock = stubFetch(...replies.map(({ response }) => () => response));

      let failure: unknown;
      streamChatCompletion(question).catch((error: unknown) => (failure = error));
      await vi.advanceTimersByTimeAsync(2 * LIMIT - 1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(LAST_LIMIT);
      expect(getRequestBody(fetchMock, 2)).toMatchObject({ model: 'openrouter/free' });
      expect(failure).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);

      expect(String(failure)).toMatch(/test-model: .*within 12000ms\. fallback-model: .*within 12000ms\. openrouter\/free: .*within 30000ms\./);
      expect(2 * LIMIT + LAST_LIMIT).toBeLessThanOrEqual(60_000);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      for (const { cancel } of replies) expect(cancel).toHaveBeenCalledTimes(1);
    });

    it('never cuts off an answer that has started, which only silence can end', async () => {
      const onInterrupted = vi.fn();
      const gap = LIMIT - 1000;
      const words = ['one', 'two', 'three', 'four', 'five', 'six'];
      const primary = makeTricklingReply(gap, ...words.map((content) => delta({ content })), null);
      const fetchMock = stubFetch(() => primary.response);

      const raw = streamChatCompletion(question, onInterrupted).then(readStream);
      await vi.advanceTimersByTimeAsync(words.length * gap);
      expect(words.length * gap).toBeGreaterThan(2 * LAST_LIMIT);
      expect(onInterrupted).not.toHaveBeenCalled();
      expect(signalOf(fetchMock, 0).aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(DEFAULT_OPENROUTER_STREAM_STALL_TIMEOUT_MS);
      expect(onInterrupted).toHaveBeenCalledTimes(1);
      expect(await raw).toBe(`${words.map((content) => delta({ content })).join('')}data: [DONE]\n\n`);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('starts at the text its caller can show, and leaves nothing out', async () => {
      const isReadable = (text: string) => text.length > 3;
      const lines = [delta({ content: '\n' }), delta({ content: 'No' }), delta({ content: ' note' })];
      stubFetch(() => new Response(`${lines.join('')}data: [DONE]\n\n`));

      const result = await streamChatCompletion(question, () => {}, isReadable);

      expect(vi.getTimerCount()).toBe(0);
      expect(await readStream(result)).toBe(`${lines.join('')}data: [DONE]\n\n`);
    });

    it.each([
      ['keep-alive lines', ': OPENROUTER PROCESSING\n\n'],
      ['hidden reasoning', delta({ content: '', reasoning: 'hidden thought' })],
      ['white space', delta({ content: '\n' })],
    ])('ends an answer that has started when only %s follow', async (_name, line) => {
      const onInterrupted = vi.fn();
      const primary = makeTricklingReply(4000, delta({ content: 'Pigeons' }), line);
      const fetchMock = stubFetch(() => primary.response);

      const raw = streamChatCompletion(question, onInterrupted).then(readStream);
      await vi.advanceTimersByTimeAsync(4000 + DEFAULT_OPENROUTER_NEXT_TEXT_TIMEOUT_MS - 1);
      expect(onInterrupted).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      expect(onInterrupted).toHaveBeenCalledTimes(1);
      expect(await raw).toContain('Pigeons');
      expect(primary.cancel).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBeLessThanOrEqual(1); // the made-up model's own
    });

    it('does not count the time a visitor takes to read', async () => {
      const lines = ['one', 'two', 'three'].map((content) => delta({ content }));
      stubFetch(() => new Response(`${lines.join('')}data: [DONE]\n\n`));

      const reader = (await streamChatCompletion(question)).getReader();
      let raw = '';
      for (let read = await reader.read(); !read.done; read = await reader.read()) {
        raw += new TextDecoder().decode(read.value);
        await vi.advanceTimersByTimeAsync(2 * DEFAULT_OPENROUTER_NEXT_TEXT_TIMEOUT_MS);
      }

      expect(raw).toBe(`${lines.join('')}data: [DONE]\n\n`);
    });
  });

  describe('remembering a model that failed', () => {
    const START = Date.UTC(2026, 11, 24);
    beforeEach(() => {
      vi.useFakeTimers({ now: START });
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    /** Asks once. `down` are the models that fail. Returns the models that were asked. */
    const ask = async (...down: string[]) => {
      const asked: string[] = [];
      vi.stubGlobal('fetch', async (_url: string, { body }: RequestInit) => {
        const { model } = JSON.parse(String(body)) as { model: string };
        asked.push(model);
        return down.includes(model)
          ? Response.json({ error: { message: 'gone' } }, { status: 404 })
          : new Response(`${delta({ content: 'An answer.' })}data: [DONE]\n\n`);
      });
      await streamChatCompletion([{ role: 'user', content: 'Hi' }]).then(readStream, () => {});
      return asked;
    };
    const ROUTER = LAST_RESORT_OPENROUTER_MODEL;

    it('leaves it out for five minutes, then asks it again', async () => {
      expect(await ask('test-model')).toEqual(['test-model', 'fallback-model']);
      await vi.advanceTimersByTimeAsync(MODEL_FAILURE_MEMORY_MS - 1);
      expect(await ask('test-model')).toEqual(['fallback-model']);
      await vi.advanceTimersByTimeAsync(1);
      expect(await ask()).toEqual(['test-model']);
      expect(MODEL_FAILURE_MEMORY_MS).toBe(300_000);
    });

    it('asks all in the usual order when all have failed, and goes back to one that answers', async () => {
      const all = ['test-model', 'fallback-model', ROUTER];
      expect(await ask(...all)).toEqual(all);
      expect(await ask('test-model')).toEqual(['test-model', 'fallback-model']);
      expect(await ask('test-model')).toEqual(['fallback-model']);
    });

    it('never leaves the last resort on its own after the first two failed', async () => {
      const all = ['test-model', 'fallback-model', ROUTER];
      expect(await ask('test-model', 'fallback-model')).toEqual(all);
      expect(await ask('test-model')).toEqual(['test-model', 'fallback-model']);
    });

    it('gives the model that is now the last one the longer time', async () => {
      envMock.OPENROUTER_FALLBACK_MODEL = ROUTER;
      expect(await ask('test-model')).toEqual(['test-model', ROUTER]);

      const slow = makeTricklingReply(13_000, ': OPENROUTER PROCESSING\n\n', delta({ content: 'Late' }), 'data: [DONE]\n\n');
      vi.stubGlobal('fetch', async () => slow.response);
      const raw = streamChatCompletion([{ role: 'user', content: 'Hi' }]).then(readStream);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await raw).toContain('Late'); // after 26 seconds
    });

    it('does not count an answer that broke off, or one that was stopped', async () => {
      vi.stubGlobal('fetch', async () => new Response(delta({ content: 'Pigeons' })));
      await readStream(await streamChatCompletion([{ role: 'user', content: 'Hi' }]));
      expect(await ask()).toEqual(['test-model']);

      const stop = new AbortController();
      vi.stubGlobal('fetch', async () => new Response(makeHangingStream()));
      const stopped = streamChatCompletion([{ role: 'user', content: 'Hi' }], undefined, undefined, stop.signal);
      await vi.advanceTimersByTimeAsync(1000);
      stop.abort();
      await expect(stopped).rejects.toThrow('stopped');
      expect(await ask()).toEqual(['test-model']);
    });

    it('never asks the same model twice for one question', async () => {
      envMock.OPENROUTER_MODEL = envMock.OPENROUTER_FALLBACK_MODEL = ROUTER;
      expect(await ask(ROUTER)).toEqual([ROUTER]);
      forgetModelFailures();
      envMock.OPENROUTER_MODEL = DEFAULT_OPENROUTER_FALLBACK_MODEL;
      envMock.OPENROUTER_FALLBACK_MODEL = '';
      const both = [DEFAULT_OPENROUTER_FALLBACK_MODEL, ROUTER];
      expect(await ask(...both)).toEqual(both);
    });
  });

  describe('stopping', () => {
    const question = [{ role: 'user' as const, content: 'Hi' }];
    let errors: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
      expect(errors).not.toHaveBeenCalled(); // it is not a failure
      errors.mockRestore();
    });
    /** A model that sends `lines` and then goes quiet. */
    const quietModel = (...lines: string[]) => {
      const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
        async () =>
          new Response(
            new ReadableStream({
              start: (controller) => {
                for (const line of lines) controller.enqueue(new TextEncoder().encode(line));
              },
            }),
          ),
      );
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    };

    it('ends the request before the first text, without asking the fallback', async () => {
      const fetchMock = quietModel();
      const stop = new AbortController();
      const result = streamChatCompletion(question, undefined, undefined, stop.signal);
      await new Promise((resolve) => setTimeout(resolve, 5));
      stop.abort();

      await expect(result).rejects.toThrow('stopped');
      expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each(['the signal', 'cancelling the stream'])('ends the request between two words, by %s', async (way) => {
      const fetchMock = quietModel(delta({ content: 'Pigeons' }));
      const onInterrupted = vi.fn();
      const stop = new AbortController();
      const reader = (await streamChatCompletion(question, onInterrupted, undefined, stop.signal)).getReader();
      await reader.read();
      const waiting = reader.read();
      await new Promise((resolve) => setTimeout(resolve, 5));

      if (way === 'the signal') stop.abort();
      else await reader.cancel();
      await waiting;

      expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true);
      expect(onInterrupted).toHaveBeenCalled(); // so that it is never saved
    });
  });
});
