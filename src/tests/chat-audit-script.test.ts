import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  judgeComponent,
  longestSharedWordRun,
  parseArgs,
  parseChatSse,
  readModelBlock,
  startModelProxy,
} from '../../scripts/chat-audit.js';

const event = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const text = (content: string) => event({ choices: [{ delta: { content } }] });

describe('scripts/chat-audit.js', () => {
  it('reads its options, and refuses ones it does not know', () => {
    expect(parseArgs([])).toMatchObject({ maxModelRequests: 40, only: null, skipLive: false });
    expect(parseArgs(['--base-url=http://x/', '--max-model-requests', '7', '--only', 'map,steps'])).toMatchObject({
      baseUrl: 'http://x',
      maxModelRequests: 7,
      only: ['map', 'steps'],
    });
    for (const wrong of [['--nope'], ['--base-url'], ['--max-model-requests', '0'], ['--only', 'nope']]) {
      expect(() => parseArgs(wrong)).toThrow();
    }
  });

  it('finds the longest run of copied words, whatever the punctuation', () => {
    expect(longestSharedWordRun('So: the loop, is the skill!', 'The loop is the *skill* and more')).toEqual({
      words: 5,
      text: 'the loop is the skill',
    });
    expect(longestSharedWordRun('Nothing', '')).toEqual({ words: 0, text: '' });
  });

  it('reads an answer and the order of its events', () => {
    const extras = { used: [{ slug: 'a' }], component: null, suggestions: [] };
    const sse = event({ sources: [] }) + text('One ') + text('two.') + event(extras) + 'data: [DONE]\n\n';
    expect(parseChatSse(sse)).toEqual({
      answer: 'One two.',
      sources: [],
      extras,
      error: null,
      order: ['sources', 'text', 'extras', 'done'],
    });
    expect(parseChatSse(event({ error: { message: 'overloaded' } })).error).toBe('overloaded');
  });

  it('tells a component that was dropped from one that was never chosen', () => {
    const judge = (written: string, received: string | null) => judgeComponent(readModelBlock(written), received);
    const asked = 'Text. <<<atlas {"used":["a"],"component":{"use":"map","notes":[]}} atlas>>>';
    expect(judge(asked, 'map')).toBe('valid');
    expect(judge(asked, null)).toBe('dropped as invalid');
    expect(judge('Text. <<<atlas {"used":["a"],"component":null} atlas>>>', null)).toBe('none chosen');
    expect(judge('Text.', null)).toBe('no block');
  });
});

describe('the model proxy', () => {
  const closers: (() => void)[] = [];
  afterEach(() => closers.splice(0).forEach((close) => close()));

  /** The proxy in front of a made-up provider, which counts what reaches it. */
  async function start(maxRequests: number, reply: (response: http.ServerResponse) => void) {
    const reached: string[] = [];
    const provider = http.createServer((request, response) => {
      reached.push(request.url ?? '');
      request.resume();
      reply(response);
    });
    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
    const upstream = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`;
    const proxy = await startModelProxy({ upstream, maxRequests, port: 0 });
    closers.push(proxy.close, () => provider.close());
    const send = (path = '/chat/completions') =>
      fetch(`http://127.0.0.1:${proxy.port}${path}`, {
        method: 'POST',
        body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'The prompt' }] }),
      });
    return { reached, send, state: proxy.state };
  }

  it('passes answers on, records them, and lets no request past the limit', async () => {
    const { reached, send, state } = await start(2, (response) => response.end(text('Hello')));

    expect(await (await send()).text()).toBe(text('Hello'));
    expect((await send('/embeddings')).status).toBe(200);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(429);
    expect((await send()).status).toBe(429);

    expect(reached).toEqual(['/v1/chat/completions', '/v1/embeddings', '/v1/chat/completions']);
    expect(state.requests).toHaveLength(2);
    expect(state.requests[0]).toEqual({ model: 'm', prompt: 'The prompt', status: 200, written: 'Hello', error: null });
  });

  it.each([
    ['stops at the daily limit', 'Rate limit exceeded: free-models-per-day', true, 1],
    ['goes on after a passing limit', 'temporarily rate-limited upstream', false, 2],
  ])('%s', async (_name, message, isDaily, requests) => {
    const { reached, send, state } = await start(9, (response) => {
      response.writeHead(429).end(JSON.stringify({ error: { message } }));
    });

    expect((await send()).status).toBe(429);
    expect((await send()).status).toBe(429);
    expect(state.dailyLimitReached).toBe(isDaily);
    expect(reached).toHaveLength(requests);
  });
});
