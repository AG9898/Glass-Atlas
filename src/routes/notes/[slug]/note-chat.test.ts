/**
 * The chat of a note page as HTML: the column, the bar, and the draft preview without either. The sheet,
 * focus, scrolling and the phone keyboard are checked in a browser (docs/TESTING.md).
 */
import type { ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { conversation, type Exchange } from '$lib/components/chat/conversation.svelte';
import { noteQuestions } from '$lib/components/chat/suggested-questions';
import { readQuestion } from '$lib/server/chat-follow-up';
import Preview from '../../admin/notes/[slug]/preview/+page.svelte';
import Page from './+page.svelte';

const screen = vi.hoisted(() => ({ isWide: true }));
vi.mock('svelte/reactivity', async (original) => ({
  ...(await original<typeof import('svelte/reactivity')>()),
  MediaQuery: class {
    get current() {
      return screen.isWide;
    }
  },
}));

type Data = ComponentProps<typeof Page>['data'];

const LINKED = {
  slug: 'loop',
  title: 'The Loop',
  takeaway: null,
  category: 'tooling',
  links: [{ sourceSlug: 'docs', words: 'the loop', sentence: 'See the loop.', wordsStart: 4 }],
};
const CONTENTS = [
  { id: 'opening', title: 'Opening', isSub: false },
  { id: 'section-why', title: 'Why', isSub: false },
];
const data = (fields: Partial<Data> = {}): Data => ({
  session: null,
  note: {
    slug: 'docs',
    title: 'Docs',
    takeaway: null,
    category: 'process',
    tags: null,
    image: null,
    mediaType: 'image-jpeg',
    publishedAt: null,
    series: null,
    minutes: 4,
  },
  bodyHtml: '<p>Text</p><h2 id="section-why">Why</h2>',
  repeatsTitle: false,
  contents: CONTENTS,
  linked: [LINKED],
  similar: [],
  ...fields,
});

const clean = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/\s+/g, ' ');
const show = (fields?: Partial<Data>) => clean(render(Page, { props: { data: data(fields) } }).body);
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, words]) => words.trim());

const asked = (question: string, noteSlug: string | null): Exchange => ({
  id: 1,
  question,
  noteSlug,
  state: 'done',
  text: 'An answer.',
  sources: [],
  extras: null,
});

beforeEach(() => {
  screen.isWide = true;
  conversation.exchanges = [];
  conversation.limit = null;
});

describe('the chat of a published note', () => {
  it('has one pane, one live region for it, no sheet, and an early way to it by keyboard', () => {
    const html = show();
    expect(html.match(/aria-label="Ask the notes"/g)).toHaveLength(1);
    expect(html.slice(html.indexOf('aria-label="Ask the notes"')).match(/role="status"/g)).toHaveLength(1);
    expect(html).not.toContain('<dialog');
    expect(html).toMatch(/<main id="main"[^>]*> ?<button[^>]*>Ask about this note<\/button> <article/);
  });

  it.each([true, false])('uses no id twice (from 1240px: %s)', (isWide) => {
    screen.isWide = isWide;
    const ids = [...show().matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has a bar with the contents, which waits for the scripts', () => {
    const bar = show().split('class="ask-bar')[1];
    expect(buttons(bar)).toEqual(['Ask about this note', 'Contents']);
    expect(bar.match(/aria-haspopup="dialog" disabled/g)).toHaveLength(2);
    expect(buttons(show({ contents: [] }).split('class="ask-bar')[1])).toEqual(['Ask about this note']);
  });

  it('has no pane yet on a narrow screen, only a closed sheet for it and one for the contents', () => {
    screen.isWide = false;
    const html = show();
    expect(html).not.toContain('aria-label="Ask the notes"');
    expect(html.match(/<dialog/g)).toHaveLength(2);
    expect(html).not.toMatch(/<dialog[^>]* open/);
    expect(show({ contents: [] }).match(/<dialog/g)).toHaveLength(1);
  });

  it('is missing from the draft preview, which keeps its contents', () => {
    const html = clean(render(Preview, { props: { data: data() } }).body);
    expect(html).not.toMatch(/Ask about this note|Ask the notes|ask-bar|<dialog/);
    expect(html).toContain('<summary');
  });
});

describe('questions to try on a note', () => {
  it('asks about this note, and what to read next only when it has links', () => {
    expect(show()).toContain('>What should I read after this one?</button>');
    expect(show({ linked: [] })).not.toContain('What should I read');
    expect(show({ linked: [] })).toContain('>What is this note about?</button>');
  });

  it('uses words that the server knows', () => {
    const [about, next] = noteQuestions(true).map((question) => readQuestion(question, true));
    expect(about.asksAboutOpenNote).toBe(true);
    expect(next.asksWhatToReadNext).toBe(true);
  });
});

describe('an answer that came along from somewhere else', () => {
  const ABOUT = 'What is this note about?';

  it('says so when "this note" was another one, and doesn’t mark the question', () => {
    conversation.exchanges = [asked(ABOUT, 'loop')];
    expect(show()).toContain('Asked on another note');
    expect(show()).not.toMatch(/aria-current="true"[^>]*> ?What is this note about/);
  });

  it('says nothing for this note, or for a question from home', () => {
    conversation.exchanges = [asked(ABOUT, 'docs')];
    expect(show()).not.toContain('Asked on another note');
    expect(show()).toMatch(/aria-current="true"[^>]*> ?What is this note about/);
    conversation.exchanges = [asked(ABOUT, null)];
    expect(show()).not.toContain('Asked on another note');
  });
});
