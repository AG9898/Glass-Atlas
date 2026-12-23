/**
 * What the chat pane shows in each state, as HTML. Focus, layout and motion are checked in a browser
 * (docs/TESTING.md).
 */
import { render } from 'svelte/server';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FoundNote } from '$lib/utils/chat-components';
import { loadAnswerParser } from './answer-parser.svelte';
import ChatPane from './ChatPane.svelte';
import { conversation, type Exchange } from './conversation.svelte';

const note = (slug: string, title: string): FoundNote => ({
  slug,
  title,
  category: 'process',
  publishedAt: '2026-06-08T00:00:00.000Z',
  minutes: 4,
  quote: { text: `Words from ${title}.`, section: { id: 'section-why', title: 'Why' } },
});
const SOURCES = [note('docs', 'Docs'), note('loop', 'The Loop')];

let nextId = 1;
const exchange = (fields: Partial<Exchange>): Exchange => ({
  id: nextId++,
  question: 'Why docs?',
  noteSlug: null,
  state: 'done',
  text: '',
  sources: SOURCES,
  extras: null,
  ...fields,
});
const answered = (fields: Partial<Exchange> = {}) =>
  exchange({
    text: 'Because **they** last.',
    extras: { used: [{ ...SOURCES[0], section: null }], component: null, suggestions: ['What next?'] },
    ...fields,
  });

function show(...exchanges: Exchange[]): string {
  conversation.exchanges = exchanges;
  return render(ChatPane)
    .body.replace(/<!--.*?-->/g, '')
    .replace(/\s+/g, ' ');
}

beforeAll(() => loadAnswerParser());
beforeEach(() => {
  conversation.limit = null;
  conversation.announcement = '';
});

describe('chat pane', () => {
  it('says what is saved before anything is asked, and offers to delete only what exists', () => {
    expect(show()).toContain('Questions and answers are saved for 24 hours, without your name, then deleted.');
    expect(show()).not.toContain('Delete this conversation now');
    expect(show(answered())).toContain('Delete this conversation now');
  });

  it('works as a page without scripts: the button is off, and there is a way to the notes', () => {
    expect(show()).toMatch(/<button disabled[^>]*>Ask</);
    expect(show()).toMatch(/<noscript>.*The chat needs JavaScript\..*href="\/notes".*<\/noscript>/);
  });

  it('has one live region, and the answer is not in it', () => {
    conversation.announcement = 'Answer ready.';
    const html = show(answered());
    expect(html.match(/role="status"|aria-live/g)).toHaveLength(1);
    expect(html).toMatch(/<p[^>]*role="status"[^>]*>Answer ready\.<\/p>/);
  });

  it('shows an answer with its notes, linked to the section, and what to ask next', () => {
    const html = show(answered({ extras: { used: SOURCES.map((n) => ({ ...n, section: n.quote!.section })), component: null, suggestions: ['What next?'] } }));
    expect(html).toContain('<strong>they</strong>');
    expect(html).toContain('From these notes');
    expect(html).toContain('href="/notes/docs#section-why"');
    expect(html).toContain('What next?');
    expect(html).not.toContain('Stop<');
  });

  it.each([
    ['waiting', '', ['Reading two notes.', 'Reading now'], ['Stop<', 'Try again']],
    ['waiting-long', '', ['Still writing.', 'these are the notes it is reading.', 'Stop<'], []],
    ['writing', 'They', ['They', 'Stop<', 'Reading now'], ['Reading two notes.']],
    ['stopped', '', ['Stopped.', 'These are the notes it was reading.', 'Ask it again'], ['Stop<']],
    ['stopped', 'They', ['They', 'this answer isn’t saved', 'Ask it again'], []],
    ['cut-short', 'They', ['They', 'cut short here, so it isn’t saved', 'Try again'], []],
    ['no-answer', '', ['The model didn’t answer.', 'Words from Docs.', 'Found in', 'Try again'], []],
    ['search-down', '', ['The search isn’t working right now', 'Try again'], ['The model']],
    ['unreachable', '', ['didn’t reach the site', 'Try again'], ['The model']],
  ] as const)('%s, with the text "%s"', (state, text, expected, unexpected) => {
    const down = state === 'search-down' || state === 'unreachable';
    const html = show(exchange({ state, text, sources: down ? [] : SOURCES }));
    for (const words of expected) expect(html).toContain(words);
    for (const words of unexpected) expect(html).not.toContain(words);
  });

  it('does not promise passages when none were found', () => {
    const html = show(exchange({ state: 'no-answer', sources: [] }));
    expect(html).toContain('The model didn’t answer. Try again in a minute.');
    expect(html).not.toContain('here is what it found');
  });

  it('offers other questions, and the notes, when no note covers the question', () => {
    const html = show(exchange({ text: 'No note on that.', sources: [] }));
    expect(html).toContain('See all notes');
    expect(html).not.toContain('From these notes');
  });

  it('folds up earlier answers, newest first', () => {
    const html = show(answered({ question: 'One?' }), answered({ question: 'Two?' }), answered({ question: 'Three?' }));
    expect(html).toContain('Follow-up');
    expect(html).toMatch(/<h3[^>]*>Three\?<\/h3>.*<summary[^>]*>.*Two\?.*<summary[^>]*>.*One\?/);
  });

  it('shows the limit in place of an answer, and keeps the answers before it', () => {
    conversation.limit = 'You can send more at 5:00 PM.';
    const html = show(answered({ question: 'One?' }));
    expect(html).toContain('You can send more at 5:00 PM. Your question is still in the box.');
    expect(html).toMatch(/<summary[^>]*>.*One\?/);
  });

  it.each(['writing', 'done'] as const)('never turns what the model, a note or a visitor wrote into HTML (%s)', (state) => {
    const evil = '<img src=x onerror=alert(1)>';
    const text = `${evil} [x](javascript:alert(1)) [y](https://evil.example) [[docs|${evil}]] \`${evil}\`\n\n\`\`\`\n${evil}\n\`\`\`\n\n**${evil}`;
    const html = show(exchange({ state, question: evil, text, sources: [{ ...SOURCES[0], title: evil }] }));
    expect(html).not.toContain('<img');
    expect(html).not.toMatch(/href="(javascript|https)/);
  });
});
