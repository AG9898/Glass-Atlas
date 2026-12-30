/**
 * The Ask page as HTML, its load, and the ways to it. Scrolling, focus and the phone keyboard are
 * checked in a browser (docs/TESTING.md).
 */
import { render } from 'svelte/server';
import { readable } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoundNote } from '$lib/utils/chat-components';
import { conversation, type Exchange } from '$lib/components/chat/conversation.svelte';
import { SUGGESTED_QUESTIONS } from '$lib/components/chat/suggested-questions';
import Nav from '$lib/components/Nav.svelte';
import { listNotes } from '$lib/server/db/notes';
import { GET as sitemap } from '../sitemap.xml/+server';
import { load } from './+page.server';
import Page from './+page.svelte';

const env = vi.hoisted((): Record<string, string | undefined> => ({}));
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_SITE_URL: 'https://glassatlas.dev/' } }));
vi.mock('$lib/server/db/notes', () => ({ listNotes: vi.fn(async () => []) }));
const current = vi.hoisted(() => ({ path: '/' }));
vi.mock('$app/stores', () => ({
  page: {
    subscribe: (run: (value: unknown) => void) =>
      readable({ url: new URL(current.path, 'https://glassatlas.dev') }).subscribe(run),
  },
}));

const note: FoundNote = { slug: 'docs', title: 'Docs', category: 'process', publishedAt: null, minutes: 4, quote: null };
let nextId = 1;
const exchange = (question: string, fields: Partial<Exchange> = {}): Exchange => ({
  id: nextId++,
  question,
  noteSlug: null,
  state: 'done',
  text: `About ${question}`,
  sources: [note],
  extras: { used: [{ ...note, section: null }], component: null, suggestions: ['What next?'] },
  ...fields,
});

function show(exchanges: Exchange[] = [], mayHaveChat = false) {
  conversation.exchanges = exchanges;
  const { head, body } = render(Page, { props: { data: { mayHaveChat, session: null } } });
  return { head, body: body.replace(/<!--.*?-->/g, '').replace(/\s+/g, ' ') };
}
const headings = (body: string) =>
  [...body.matchAll(/<h([1-6])[^>]*>(.*?)<\/h\1>/g)].map(([, level, words]) => `${level} ${words.replace(/<[^>]+>/g, '')}`);

beforeEach(() => {
  conversation.limit = null;
  conversation.isLoaded = false;
  conversation.isArriving = false;
  conversation.announcement = '';
  delete env.CHAT_SESSION_COOKIE_NAME;
});

describe('/ask without a conversation', () => {
  it('starts with questions to try and what is saved', () => {
    const { head, body } = show();
    expect(headings(body)).toEqual(['1 What do you want to know?']);
    for (const question of SUGGESTED_QUESTIONS) expect(body).toContain(`>${question}</button>`);
    expect(body).toContain('I keep questions and answers for 24 hours, without your name, then delete them.');
    expect(body).not.toContain('New conversation');
    expect(body.match(/<main id="main" tabindex="-1"/g)).toHaveLength(1);
    expect(head).toContain('<title>Ask the notes | Glass Atlas by Aden Guo</title>');
    expect(head).toMatch(/<meta name="description" content="[^"]{50,160}"/);
  });

  it('waits for a conversation that may be there, and only as long as that isn’t known', () => {
    const waiting = show([], true).body;
    expect(waiting).toContain('Loading your conversation.');
    expect(waiting).not.toContain('What do you want to know?');
    conversation.isLoaded = true;
    expect(show([], true).body).toContain('What do you want to know?');
  });

  it.each([false, true])('has a way to the notes without scripts (may have a chat: %s)', (mayHaveChat) => {
    const { body } = show([], mayHaveChat);
    expect(body).toMatch(/<noscript>.*The chat needs JavaScript\..*href="\/notes".*<\/noscript>/);
    expect(body).toMatch(/<(ul|p) class="[^"]*needs-script/);
  });
});

it('/ask waits for a conversation from the portfolio too, also without the cookie', () => {
  conversation.isArriving = true;
  expect(show().body).not.toContain('What do you want to know?');
});

describe('/ask with a conversation', () => {
  it('shows every question and answer, oldest first, under headings in order', () => {
    const { body } = show([exchange('One?'), exchange('Two?'), exchange('Three?')]);
    expect(headings(body)).toEqual(['1 Ask the notes', '2 Your conversation', '3 One?', '3 Two?', '3 Three?']);
    expect(body).toMatch(/About One\?.*About Two\?.*About Three\?/);
    expect(body.match(/href="\/notes\/docs"/g)).toHaveLength(3);
    expect(body).not.toMatch(/Follow-up|<summary|Open the full chat/);
  });

  it('has the question box after the conversation, with a way to start over', () => {
    expect(show([exchange('One?')]).body).toMatch(/<h3.*One\?.*<form.*>New conversation<\/button>/);
  });

  it('has one live region, whatever is on the page, and no id twice', () => {
    conversation.announcement = 'Answer ready.';
    const { body } = show([exchange('One?'), exchange('Two?', { state: 'stopped' }), exchange('Three?', { state: 'writing' })]);
    expect(body.match(/role="status"|aria-live/g)).toHaveLength(1);
    expect(body).toMatch(/<p[^>]*role="status"[^>]*>Answer ready\.<\/p>/);
    const ids = [...body.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('puts the limit after the answers, also when there are none', () => {
    conversation.limit = 'You can send more at 5:00 PM.';
    expect(headings(show([exchange('One?')]).body).slice(2)).toEqual(['3 One?', '3 That’s all for now']);
    const { body } = show();
    expect(body).toContain('You can send more at 5:00 PM. Your question is still in the box.');
    expect(body).not.toContain('What do you want to know?');
  });
});

describe('/ask load', () => {
  const loadWith = (...names: string[]) =>
    load({ cookies: { get: (name: string) => (names.includes(name) ? 'x' : undefined) } } as unknown as Parameters<typeof load>[0]);

  it('says whether the visitor has the chat’s cookie, and nothing about it', () => {
    expect(loadWith('chat_session')).toEqual({ mayHaveChat: true });
    expect(loadWith('other')).toEqual({ mayHaveChat: false });
    env.CHAT_SESSION_COOKIE_NAME = 'other';
    expect(loadWith('other')).toEqual({ mayHaveChat: true });
    expect(listNotes).not.toHaveBeenCalled();
  });
});

describe('ways to /ask', () => {
  it('is in the header between Home and Notes, and marked on the page itself', () => {
    current.path = '/ask';
    const { body } = render(Nav);
    const links = [...body.matchAll(/<a href="([^"]+)" class="ga-nav__item[^"]*"([^>]*)>/g)];
    expect(links.map(([, href]) => href)).toEqual(['/', '/ask', '/notes']);
    expect(links.map(([, , rest]) => rest.includes('aria-current="page"'))).toEqual([false, true, false]);
  });

  it('is in the sitemap, like How it works', async () => {
    const event = { url: new URL('https://glassatlas.dev/sitemap.xml') };
    const xml = await (await sitemap(event as Parameters<typeof sitemap>[0])).text();
    expect(xml).toContain('<loc>https://glassatlas.dev/ask</loc>');
    expect(xml).toContain('<loc>https://glassatlas.dev/how-it-works</loc>');
  });
});
