/**
 * What every public page puts in <head>, and what the map does there before Svelte runs.
 */
import { createRawSnippet, type Component } from 'svelte';
import { render } from 'svelte/server';
import { readable } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Layout from '../routes/+layout.svelte';
import Home from '../routes/+page.svelte';
import Ask from '../routes/ask/+page.svelte';
import HowItWorks from '../routes/how-it-works/+page.svelte';
import Notes from '../routes/notes/+page.svelte';
import Note from '../routes/notes/[slug]/+page.svelte';

vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_SITE_URL: 'https://glassatlas.dev/' } }));
const current = vi.hoisted(() => ({ path: '/' }));
vi.mock('$app/stores', () => ({
  page: {
    subscribe: (run: (value: unknown) => void) =>
      readable({ url: new URL(current.path, 'https://glassatlas.dev') }).subscribe(run),
  },
}));

const LISTED = {
  slug: 'docs',
  title: 'Docs',
  takeaway: null,
  category: 'process',
  publishedAt: null,
  words: 3,
  minutes: 1,
  foundByTag: null,
  linkedCategories: [],
};
const NOTE = { ...LISTED, takeaway: 'What the note says.', tags: null, image: null, mediaType: 'image-jpeg', series: null };
const PAGES: [path: string, page: unknown, data: object][] = [
  ['/', Home, { home: new Promise(() => {}) }],
  ['/ask', Ask, { mayHaveChat: false }],
  ['/how-it-works', HowItWorks, {}],
  ['/notes', Notes, { notes: [LISTED], all: [LISTED], connections: [], topics: [], topic: '', q: '', sort: 'newest' }],
  ['/notes/docs', Note, { note: NOTE, bodyHtml: '', repeatsTitle: false, contents: [], linked: [], similar: [] }],
];

const children = createRawSnippet(() => ({ render: () => '<main></main>' }));
const layoutHead = () => render(Layout, { props: { children, data: { session: null } } as never }).head;
const headOf = (page: unknown, data: object) => render(page as Component<{ data: object }>, { props: { data } }).head;
const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;

beforeEach(() => {
  current.path = '/';
});

describe('the head of a public page', () => {
  it.each(PAGES)('%s has one of everything, together with the layout', (path, page, data) => {
    current.path = path;
    const head = layoutHead() + headOf(page, data);
    expect(count(head, /<title>/g)).toBe(1);
    for (const name of ['name="description"', 'property="og:title"', 'property="og:description"', 'property="og:url"']) {
      expect(count(head, new RegExp(`<meta ${name}`, 'g')), name).toBe(1);
    }
    expect(head).toContain(`<meta property="og:url" content="https://glassatlas.dev${path}"`);
    expect(head).toMatch(/<title>[^<]+ \| Glass Atlas by Aden Guo<\/title>/);
    expect(head).toContain('<meta name="author" content="Aden Guo"');
    expect(head).toContain('<meta property="og:site_name" content="Glass Atlas by Aden Guo"');
  });

  it('says about a note what the author says', () => {
    const [, page, data] = PAGES[4];
    expect(headOf(page, data)).toContain('<meta name="description" content="What the note says."');
    expect(headOf(page, data)).toContain('<title>Docs | Glass Atlas by Aden Guo</title>');
  });
});

describe('what a page says for search engines', () => {
  const [home, ask, , , note] = PAGES;
  const dataOf = ([, page, data]: (typeof PAGES)[number], more = {}) => {
    const found = headOf(page, { ...data, ...more }).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g);
    return found?.map((tag) => JSON.parse(tag.replace(/<\/?script[^>]*>/g, '')));
  };
  const author = { '@type': 'Person', name: 'Aden Guo', url: 'https://adenguo.com' };

  it('names the author of the site on home, and of the note on a note', () => {
    expect(dataOf(home)).toEqual([
      expect.objectContaining({ '@type': 'WebSite', url: 'https://glassatlas.dev/', author: expect.objectContaining(author) }),
    ]);
    const publishedAt = new Date('2026-06-08T12:00:00Z');
    expect(dataOf(note, { note: { ...NOTE, publishedAt } })).toEqual([
      expect.objectContaining({
        '@type': 'BlogPosting',
        headline: 'Docs',
        description: 'What the note says.',
        datePublished: '2026-06-08T12:00:00.000Z',
        url: 'https://glassatlas.dev/notes/docs',
        author: expect.objectContaining(author),
      }),
    ]);
    expect(dataOf(ask)).toBeUndefined();
  });

  it('gives no date for a note without one, and lets no title end the tag', () => {
    const title = '</script><script>alert(1)</script>';
    const [data] = dataOf(note, { note: { ...NOTE, title } }) ?? [];
    expect(data.headline).toBe(title);
    expect(data).not.toHaveProperty('datePublished');
  });

  it('introduces the author in the description of home', () => {
    expect(headOf(home[1], home[2])).toContain('<meta name="description" content="I’m Aden Guo, and this is my blog.');
  });
});

describe('/notes opened at #map', () => {
  const [, script] = /<script>([\s\S]*?)<\/script>/.exec(headOf(PAGES[3][1], PAGES[3][2])) ?? [];

  it.each([
    ['#map', ['opens-map']],
    ['', []],
    ['#main', []],
  ])('with %j marks the page before it is drawn as %j', (hash, expected) => {
    const added: string[] = [];
    const root = { classList: { add: (name: string) => added.push(name) } };
    new Function('location', 'document', script)({ hash }, { documentElement: root });
    expect(added).toEqual(expected);
  });
});
