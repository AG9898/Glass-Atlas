import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const PORTFOLIO = 'https://adenguo.com';
const APP_HTML = readFileSync('src/app.html', 'utf8');

type Listener = (event: { source: unknown; origin: string; data: unknown }) => void;

/** A page of this site, in a frame unless it is its own top. */
function open({ hash = '', path = '/ask', isFramed = false } = {}) {
  const classes = new Set<string>();
  const listeners = new Set<Listener>();
  const storage: Record<string, string> = {};
  const sessionStorage = {
    getItem: (key: string) => storage[key] ?? null,
    setItem: (key: string, value: string) => void (storage[key] = value),
    removeItem: (key: string) => void delete storage[key],
  };
  const tab = {
    opener: 'the frame' as unknown,
    closed: false,
    stored: {} as Record<string, string>,
    sessionStorage: { setItem: (key: string, value: string) => void (tab.stored[key] = value) },
    location: { replace: vi.fn() },
  };
  const parent = { postMessage: vi.fn() };
  const page: Record<string, unknown> = {
    parent,
    open: vi.fn((): typeof tab | null => tab),
    location: { origin: 'https://glassatlas.dev', pathname: path, search: '', hash },
    history: { state: null, replaceState: vi.fn() },
    document: {
      documentElement: {
        classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
      },
    },
    sessionStorage,
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
  };
  page.window = page;
  page.top = isFramed ? parent : page;
  for (const [name, value] of Object.entries(page)) vi.stubGlobal(name, value);
  // The script leaves its result on `window`, which is the global object in a browser.
  Object.defineProperty(page, 'arrival', {
    get: () => globalThis.arrival,
    set: (value) => vi.stubGlobal('arrival', value),
  });
  vi.stubGlobal('arrival', undefined);

  const script = /<script>([^]*?)<\/script>/.exec(APP_HTML)![1];
  new Function('window', script)(page);
  const say = (event: Partial<Parameters<Listener>[0]>) =>
    [...listeners].forEach((listener) => listener({ source: parent, origin: PORTFOLIO, data: null, ...event }));
  return { page, classes, listeners, storage, tab, parent, say, module: () => import('./arrival') };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the address', () => {
  it('loses the code and the question before anything else in the page runs', async () => {
    expect(APP_HTML.indexOf('handoff')).toBeLessThan(APP_HTML.indexOf('%sveltekit.head%'));
    const { page, classes, module } = open({ hash: '#handoff=abc&question=Why%3F+%26+how', path: '/notes/docs' });

    expect((page.history as { replaceState: unknown }).replaceState).toHaveBeenCalledWith(null, '', '/notes/docs');
    expect([...classes]).toEqual(['arriving']);
    const { takeHandoffCode, takeQuestion, isFramed } = await module();
    expect(isFramed).toBe(false);
    expect([takeHandoffCode(), takeHandoffCode()]).toEqual(['abc', null]);
    expect(classes.size).toBe(0);
    expect(takeQuestion()?.question).toBe('Why? & how');
    expect(takeQuestion()).toBeNull();
  });

  it.each(['', '#section-why', '#my-handoff=abc'])('is left alone with "%s"', async (hash) => {
    const { page, classes, module } = open({ hash });

    expect((page.history as { replaceState: unknown }).replaceState).not.toHaveBeenCalled();
    expect(classes.size).toBe(0);
    const { takeHandoffCode, takeQuestion } = await module();
    expect([takeHandoffCode(), takeQuestion()]).toEqual([null, null]);
  });
});

describe('a question in the address', () => {
  it('counts as asked only when this site left the same one in the tab', async () => {
    const { storage, module } = open({ hash: '#question=Why%3F' });
    storage['chat-asked-in-frame'] = JSON.stringify({ question: 'Why?', noteSlug: 'docs' });

    expect((await module()).takeQuestion()).toEqual({ question: 'Why?', noteSlug: 'docs', isAsked: true });
    expect(storage).toEqual({});
  });

  it.each([undefined, '{"question":"Something else","noteSlug":"docs"}', 'not json', 'null'])(
    'is only a suggestion with %s in the tab, as from a link',
    async (stored) => {
      const { storage, module } = open({ hash: `#question=${'x'.repeat(3000)}` });
      if (stored) storage['chat-asked-in-frame'] = stored;

      expect((await module()).takeQuestion()).toEqual({ question: 'x'.repeat(2000), noteSlug: null, isAsked: false });
    },
  );
});

describe('asking in the frame', () => {
  const start = async () => {
    const opened = open({ isFramed: true });
    const { askInNewTab, isFramed } = await opened.module();
    expect(isFramed).toBe(true);
    expect([...opened.classes]).toEqual(['framed']);
    return { ...opened, askInNewTab };
  };

  it('opens the tab during the press, cut off from the portfolio, and brings the code', async () => {
    const { askInNewTab, tab, parent, say, listeners } = await start();

    expect(askInNewTab(' Why & how? ', 'docs')).toBe(true);

    expect(tab.opener).toBeNull();
    expect(tab.location.replace).not.toHaveBeenCalled();
    const [[message, target]] = parent.postMessage.mock.calls;
    expect(target).toBe(PORTFOLIO);
    expect(message).toEqual({ type: 'handoff-code-wanted', id: expect.any(String) });
    say({ data: { type: 'handoff-code', id: message.id, code: 'abc' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(tab.location.replace.mock.calls).toEqual([
      ['https://glassatlas.dev/ask#handoff=abc&question=Why+%26+how%3F'],
    ]);
    expect(Object.values(tab.stored)).toEqual(['{"question":"Why & how?","noteSlug":"docs"}']);
    expect(listeners.size).toBe(0);
  });

  it('listens to nobody but the portfolio around it, and goes on without a code after two seconds', async () => {
    const { askInNewTab, tab, parent, say } = await start();
    askInNewTab('Why?');
    const { id } = parent.postMessage.mock.calls[0][0];
    const data = { type: 'handoff-code', id, code: 'evil' };

    say({ origin: 'https://evil.example', data });
    say({ origin: 'https://adenguo.com.evil.example', data });
    say({ source: { another: 'window' }, data });
    say({ data: { ...data, id: 'x' } });
    say({ data: { ...data, type: 'x' } });
    say({ data: null });
    await vi.advanceTimersByTimeAsync(1999);
    expect(tab.location.replace).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(tab.location.replace.mock.calls).toEqual([['https://glassatlas.dev/ask#question=Why%3F']]);
  });

  it('goes on at once when the portfolio has no conversation', async () => {
    const { askInNewTab, tab, parent, say } = await start();
    askInNewTab('Why?');
    say({ data: { type: 'handoff-code', id: parent.postMessage.mock.calls[0][0].id, code: null } });
    await vi.advanceTimersByTimeAsync(0);
    expect(tab.location.replace.mock.calls).toEqual([['https://glassatlas.dev/ask#question=Why%3F']]);
  });

  it('says when the browser blocks the tab, and asks for no code', async () => {
    const { askInNewTab, page, parent } = await start();
    vi.mocked(page.open as () => null).mockReturnValue(null);

    expect(askInNewTab('Why?')).toBe(false);
    expect(parent.postMessage).not.toHaveBeenCalled();
  });
});
