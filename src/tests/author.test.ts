/**
 * Where the site says whose it is: home, a note, and the links to find them.
 */
import { render } from 'svelte/server';
import { readable } from 'svelte/store';
import { describe, expect, it, vi } from 'vitest';
import NoteHero from '$lib/components/NoteHero.svelte';
import { checkContent } from '$lib/server/portfolio-content';
import example from '$lib/server/portfolio-content-example.json';
import { ABOUT_AUTHOR_ID, AUTHOR } from '$lib/utils/site';
import Home from '../routes/+page.svelte';

vi.mock('$env/dynamic/public', () => ({ env: {} }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$app/stores', () => ({ page: readable({ url: new URL('https://glassatlas.dev/') }) }));

const home = () =>
  render(Home, { props: { data: { home: new Promise(() => {}) } } as never }).body.replace(/<!--.*?-->/g, '');

describe('home', () => {
  it('starts with who is speaking, and says that this is a blog', () => {
    expect(home()).toMatch(
      /<h1[^>]*>I’m Aden Guo, a developer who would rather show the work\.<\/h1>\s*<p[^>]*>This is my blog\. I write about building software and working with AI agents\.<\/p>/,
    );
  });

  it('ends with the introduction, before the notes have loaded too', () => {
    const [before, section] = home().split(`<section id="${ABOUT_AUTHOR_ID}"`);
    expect(before).toContain('Loading the notes.');
    expect(section).toContain('Who writes this');
    expect(section).not.toContain('<section');
    const addresses = [...section.matchAll(/<a href="([^"]+)"/g)].map(([, href]) => href);
    expect(addresses).toEqual([AUTHOR.portfolio, `mailto:${AUTHOR.email}`, AUTHOR.github, AUTHOR.linkedin]);
  });
});

it('uses the addresses the portfolio publishes', () => {
  const { content } = checkContent(example);
  const link = (id: string) => content.links.find((other) => other.id === id)?.url;
  expect(AUTHOR.portfolio).toBe(content.site);
  expect(link('email')).toContain(`mailto:${AUTHOR.email}?`);
  expect([AUTHOR.github, AUTHOR.linkedin]).toEqual([link('github'), link('linkedin')]);
});

describe('a note', () => {
  const note = { title: 'Docs', takeaway: null, category: null, publishedAt: '2026-06-08T12:00:00.000Z', minutes: 1 };
  const hero = (props: { tag: 'h1' | 'h3'; href?: string }) =>
    render(NoteHero, { props: { note, linked: [], ...props } }).body.replace(/<!--.*?-->/g, '');

  it('has its author beside its date, with a link to the introduction', () => {
    expect(hero({ tag: 'h1' })).toMatch(
      new RegExp(`<a href="/#${ABOUT_AUTHOR_ID}" rel="author"[^>]*>By Aden Guo</a>\\s*<time`),
    );
  });

  it('does not repeat it on home', () => {
    expect(hero({ tag: 'h3', href: '/notes/docs' })).not.toContain('Aden Guo');
  });
});
