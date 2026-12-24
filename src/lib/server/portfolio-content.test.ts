import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The portfolio's real output. docs/TESTING.md says how to renew it.
import example from './portfolio-content-example.json';

const env = vi.hoisted((): Record<string, string | undefined> => ({}));
vi.mock('$env/dynamic/private', () => ({ env }));

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answer = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);

/** A fresh copy for each test, because the module remembers what it read. */
async function load() {
  vi.resetModules();
  return import('./portfolio-content');
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00Z') });
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  fetchMock.mockReset().mockImplementation(async () => answer(example));
  delete env.PORTFOLIO_CONTENT_URL;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('getPortfolioContent', () => {
  it('reads on first use, once for simultaneous questions, and then once a day', async () => {
    const { getPortfolioContent } = await load();
    expect(fetchMock).not.toHaveBeenCalled();

    const [first, second] = await Promise.all([getPortfolioContent(), getPortfolioContent()]);
    expect(first?.apps).toHaveLength(12);
    expect(second).toBe(first);
    vi.advanceTimersByTime(DAY - 1);
    await getPortfolioContent();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://adenguo.com/guide-content.json');

    vi.advanceTimersByTime(1);
    await getPortfolioContent();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reads from another address when one is set', async () => {
    env.PORTFOLIO_CONTENT_URL = 'http://localhost:3000/guide-content.json';
    await (await load()).getPortfolioContent();
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/guide-content.json');
  });

  const big = { ...example, padding: 'x'.repeat(100_000) };
  it.each([
    ['a refused connection', async () => Promise.reject(new TypeError('fetch failed'))],
    ['an error status', async () => answer(example, { status: 500 })],
    ['a file that is too large', async () => answer(big)],
    ['broken JSON', async () => new Response('{"version": 1, "apps": [')],
    ['an unknown version', async () => answer({ ...example, version: 2 })],
    ['a file without apps', async () => answer({ ...example, apps: [] })],
  ])('keeps the last good copy after %s, and tries again after five minutes', async (_, fail) => {
    const { getPortfolioContent } = await load();
    fetchMock.mockImplementationOnce(fail);
    expect(await getPortfolioContent()).toBeNull();
    expect(console.error).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5 * MINUTE - 1);
    expect(await getPortfolioContent()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    const good = await getPortfolioContent();
    expect(good?.apps).toHaveLength(12);

    vi.advanceTimersByTime(DAY);
    fetchMock.mockImplementationOnce(fail);
    expect(await getPortfolioContent()).toBe(good);
    expect(await getPortfolioContent()).toBe(good);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['no answer', (signal: AbortSignal) => waitForAbort(signal)],
    [
      'an answer that stops halfway',
      async (signal: AbortSignal) =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"version": 1,'));
              signal.addEventListener('abort', () => controller.error(signal.reason));
            },
          }),
        ),
    ],
  ])('gives up after five seconds with %s', async (_, hang) => {
    const { getPortfolioContent } = await load();
    fetchMock.mockImplementationOnce((_url, init) => hang(init.signal as AbortSignal));
    const settled = vi.fn();
    const reading = getPortfolioContent().then(settled);

    await vi.advanceTimersByTimeAsync(4999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await reading;
    expect(settled).toHaveBeenCalledWith(null);
  });
});

function waitForAbort(signal: AbortSignal): Promise<Response> {
  return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
}

describe('checkContent', () => {
  it("keeps everything in the portfolio's real file", async () => {
    const { checkContent } = await load();
    const { content, dropped } = checkContent(example);
    expect(dropped).toEqual([]);
    expect(content.site).toBe('https://adenguo.com');
    expect(content.apps.flatMap((app) => app.sections)).toHaveLength(48);
    expect(content.links).toHaveLength(12);
    expect(content.apps.find(({ id }) => id === 'bfr')?.sections[3].spots).toEqual(['chart', 'cost']);
  });

  const section = { id: 'overview', label: 'Overview', spots: ['chart'], text: 'Text.' };
  const app = { id: 'one', label: 'One', path: '/one', names: ['one'], summary: 'First.', sections: [section] };
  const link = { id: 'site', label: 'Site', url: 'https://example.com', app: 'one', section: 'overview' };
  const file = { version: 1, site: 'https://adenguo.com', apps: [app], links: [link] };

  it('ignores fields it does not know', async () => {
    const { checkContent } = await load();
    const { content, dropped } = checkContent({ ...file, extra: 1, apps: [{ ...app, extra: 2 }] });
    expect(dropped).toEqual([]);
    expect(content).toEqual(checkContent(file).content);
  });

  it.each([
    ['not an object', null],
    ['the same id', app],
    ['an id with other characters', { ...app, id: 'two]\n' }],
    ['no label', { ...app, id: 'two', label: ' ' }],
    ['a label that is too long', { ...app, id: 'two', label: 'x'.repeat(61) }],
    ['a path to another site', { ...app, id: 'two', path: '//example.com' }],
    ['a summary that is too long', { ...app, id: 'two', summary: 'x'.repeat(401) }],
  ])('drops only an app with %s', async (_, bad) => {
    const { checkContent } = await load();
    const { content, dropped } = checkContent({ ...file, apps: [app, bad, { ...app, id: 'three' }] });
    expect(content.apps.map(({ id }) => id)).toEqual(['one', 'three']);
    expect(dropped).toEqual(['apps/1']);
  });

  it('drops only the broken parts of an app', async () => {
    const { checkContent } = await load();
    const sections = [
      { ...section, id: 'long', text: 'x'.repeat(8001) },
      { ...section, id: 'empty', text: '' },
      { ...section, spots: ['chart', 5, 'a b'], alsoShows: [{ app: 'one', section: 'gone' }, { app: 'one' }] },
    ];
    const { content, dropped } = checkContent({ ...file, apps: [{ ...app, names: ['ONE', '', 7], sections }] });
    expect(content.apps).toEqual([{ ...app, sections: [{ ...section, alsoShows: [] }] }]);
    expect(dropped).toHaveLength(8);
  });

  it.each([
    ['a script', { ...link, url: 'javascript:alert(1)' }],
    ['plain http', { ...link, url: 'http://example.com' }],
    ['no address', { ...link, url: 'example' }],
    ['an unknown app', { ...link, app: 'two' }],
    ['an unknown section', { ...link, section: 'two' }],
  ])('drops a link with %s', async (_, bad) => {
    const { checkContent } = await load();
    const email = { ...link, id: 'email', url: 'mailto:someone@example.com?subject=Hi' };
    const { content } = checkContent({ ...file, links: [{ ...bad, id: 'bad' }, email] });
    expect(content.links).toEqual([email]);
  });
});

describe('hasPlace', () => {
  it.each([
    [{ app: 'bfr' }, true],
    [{ app: 'bfr', section: 'scaling', spot: 'cost' }, true],
    [{ app: 'nothing' }, false],
    [{ app: 'cloo', section: 'scaling' }, false],
    [{ app: 'bfr', section: 'overview', spot: 'cost' }, false],
    [{ app: 'bfr', spot: 'cost' }, false],
  ])('%j: %s', async (place, expected) => {
    const { checkContent, hasPlace } = await load();
    expect(hasPlace(checkContent(example).content, place)).toBe(expected);
  });
});
