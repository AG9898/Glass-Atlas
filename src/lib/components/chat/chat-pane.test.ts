/**
 * What the chat pane shows in each state, as HTML. Focus, layout and motion are checked in a browser
 * (docs/TESTING.md).
 */
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AnswerComponent, AnswerNote, ExampleAnswer, FoundNote, Quote, UsedNote } from '$lib/utils/chat-components';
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
  conversation.readMarks.keepOnly([]);
});

describe('chat pane', () => {
  it('says what is saved before anything is asked, and offers to delete only what exists', () => {
    expect(show()).toContain('I keep questions and answers for 24 hours, without your name, then delete them.');
    expect(show()).not.toContain('Delete this conversation now');
    expect(show(answered())).toContain('Delete this conversation now');
  });

  it('works as a page without scripts: the button is off, and there is a way to the notes', () => {
    expect(show()).toMatch(/<button type="submit" disabled[^>]*>Ask</);
    expect(show()).toMatch(/<noscript>.*The chat needs JavaScript\..*href="\/notes".*<\/noscript>/);
  });

  it('says next to the box what happens to a question in the portfolio’s window', () => {
    expect(show()).toMatch(/<p class="framed[^>]*>Your question opens in the full chat, in a new tab\.<\/p>/);
  });

  it('leads to the full chat', () => {
    expect(show()).toMatch(/<a href="\/ask"[^>]*>Open the full chat<\/a>/);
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
    ['waiting', '', ['Reading two notes.', 'Reading now', 'Stop<'], ['Ask<', 'Try again']],
    ['waiting-long', '', ['Still writing.', 'these are the notes it is reading.', 'Stop<'], []],
    ['writing', 'They', ['They', 'Stop<', 'Reading now'], ['Reading two notes.']],
    ['writing', '**', ['Reading two notes.', 'Stop<'], ['**']],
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

  it('offers Ask again for a question that is typed while an answer is written', () => {
    conversation.draft = 'And this?';
    const html = show(exchange({ state: 'writing', text: 'They' }));
    conversation.draft = '';
    expect(html).toContain('Ask<');
    expect(html).not.toContain('Stop<');
  });

  it('shows only the words that have come up so far, and keeps what belongs under them for the end', () => {
    const html = (shown?: number) => show(answered({ text: 'Because **they last** long.', shown }));
    expect(html(12)).toMatch(/Because <strong>they<\/strong><\/p>/);
    expect(html(12)).not.toMatch(/From these notes|What next\?/);
    expect(html(12)).toContain('Reading now');
    expect(html()).toMatch(/they last<\/strong> long\..*From these notes.*What next\?/);
  });

  it('keeps a stopped answer as it was on screen, also once it is folded up', () => {
    const stopped = () => exchange({ state: 'stopped', text: 'Because **they last** long.', shown: 12 });
    for (const html of [show(stopped()), show(stopped(), answered({ text: 'Next.' }))]) {
      expect(html).toMatch(/Because <strong>they<\/strong><\/p>/);
      expect(html).not.toContain('long.');
    }
  });

  it('does not promise passages when none were found', () => {
    const html = show(exchange({ state: 'no-answer', sources: [] }));
    expect(html).toContain('The model didn’t answer. Try again in a minute.');
    expect(html).not.toContain('here is what it found');
  });

  describe('the link to the portfolio', () => {
    const portfolio = { label: 'BFR', url: 'https://adenguo.com/bfr', isSource: true };
    const nothing = { used: [], component: null, suggestions: [] };

    it('is a plain link under an answer that says where it comes from, without notes', () => {
      const html = show(answered({ sources: [], extras: { ...nothing, portfolio } }));
      expect(html.match(/adenguo\.com/g)).toHaveLength(1);
      expect(html).toMatch(/<a[^>]* href="https:\/\/adenguo\.com\/bfr"[^>]*>Continue on my portfolio: BFR\u2060<svg/);
      expect(html).toContain('This answer comes from my portfolio.');
      expect(html).not.toContain('From these notes');
      expect(html).not.toContain('See all notes');
    });

    it('does not claim an answer that came from notes', () => {
      const { extras } = answered();
      const html = show(answered({ extras: { ...extras!, portfolio: { ...portfolio, isSource: false } } }));
      expect(html).toContain('Continue on my portfolio: BFR');
      expect(html).toContain('From these notes');
      expect(html).not.toContain('This answer comes from');
    });

    it('names no page for the portfolio itself, and does not call the written reply an answer from it', () => {
      const itself = { url: 'https://adenguo.com/', isSource: false };
      const html = show(answered({ sources: [], extras: { ...nothing, portfolio: itself } }));
      expect(html).toMatch(/Continue on my portfolio\u2060<svg/);
      expect(html).not.toContain('This answer comes from');
      expect(html).not.toContain('See all notes');
    });

    it('leaves an earlier, folded answer with only where it came from', () => {
      const html = show(answered({ sources: [], extras: { ...nothing, portfolio } }), answered());
      expect(html).toContain('From my portfolio.');
      expect(html).not.toContain('adenguo.com');
    });

    it('goes with the buttons of an answer that was given there', () => {
      const links = [{ label: 'Cloo on GitHub', url: 'https://github.com/x/cloo' }];
      const itself = { url: 'https://adenguo.com/', isSource: true };
      const html = show(answered({ sources: [], extras: { ...nothing, portfolio: itself, links } }));
      expect(html).toMatch(/<a[^>]* href="https:\/\/github\.com\/x\/cloo"[^>]*>Cloo on GitHub<\/a>/);
      expect(html).toContain('This answer comes from my portfolio.');
      expect(html).not.toContain('See all notes');
    });

    it('is said in the storage notice, with how long the copy is kept', () => {
      expect(show()).toContain('If you continue on my portfolio, it gets a copy, deleted after the same 24 hours.');
    });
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

describe('answer components', () => {
  const [docs, loop]: AnswerNote[] = SOURCES;
  const quote = (text: string, section: Quote['section'] = null): Quote => ({ text, section });
  const why = { id: 'section-why', title: 'Why' };
  const compare = (...points: string[]): AnswerComponent => ({
    use: 'compare',
    notes: [docs, loop],
    points: points.map((about) => ({ about, quotes: [quote(`Docs on ${about}.`, why), quote(`Loop on ${about}.`)] })),
  });
  const path = (linkWords: string | null): AnswerComponent => ({
    use: 'path',
    stops: [
      { note: docs, why: 'Start here.', linkWords: null },
      { note: { ...loop, minutes: 1 }, why: 'Then this.', linkWords },
    ],
  });
  const passage = (before: string[], after: string[]): AnswerComponent => ({
    use: 'passage',
    note: docs,
    quote: quote('The words.', why),
    before,
    after,
  });
  const dated = (at: string | null, note: AnswerNote): { note: AnswerNote; quote: Quote | null } => ({
    note: { ...note, publishedAt: at },
    quote: quote(`On ${note.title}.`, why),
  });
  const last: AnswerNote = { ...docs, slug: 'last', title: 'Last' };
  const timeline = (...dates: (string | null)[]): AnswerComponent => ({
    use: 'timeline',
    stops: [docs, loop, last].map((note, i) => dated(dates[i], note)),
  });
  const steps = (...parts: [string | null, ...string[]][]): AnswerComponent => ({
    use: 'steps',
    note: docs,
    section: why,
    parts: parts.map(([intro, ...steps]) => ({ intro, steps })),
  });
  const map = (words: string | null): AnswerComponent => ({
    use: 'map',
    notes: [docs, loop],
    connections: words
      ? [{ sourceSlug: 'docs', targetSlug: 'loop', words, sentence: `See ${words}.`, wordsStart: 4, section: why }]
      : [],
  });
  const showWith = (component: AnswerComponent, fields: Partial<Exchange> = {}) =>
    show(answered({ extras: { used: SOURCES.map((n) => ({ ...n, section: null })), component, suggestions: [] }, ...fields }));

  it('Compare shows one point, and keeps room for the others', () => {
    const html = showWith(compare('Cost', 'Speed'), { choice: 1 });
    expect(html).toContain('aria-label="What to compare"');
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*><span[^>]*>Cost<.*<button[^>]*aria-pressed="true"[^>]*><span[^>]*>Speed</);
    expect(html).toMatch(/<div class="off [^"]*"><blockquote[^>]*>Docs on Cost\./);
    expect(html).toMatch(/<div class="svelte-[^"]*"><blockquote[^>]*>Docs on Speed\./);
    expect(html).toContain('href="/notes/docs#section-why"');
    expect(html).toContain('href="/notes/loop#opening"');
  });

  it('Compare has nothing to press when there is one point', () => {
    const html = showWith(compare('Cost'));
    expect(html).toMatch(/<p[^>]*>Cost<\/p>/);
    expect(html).not.toContain('What to compare');
  });

  it('Reading path adds up the time that is left', () => {
    const html = () => showWith(path('the loop'));
    expect(html()).toContain('5 minutes in all. Tick a note off once you have read it.');
    expect(html()).toContain('aria-label="I have read Docs"');
    conversation.readMarks.set('docs', true);
    expect(html()).toContain('1 minute left. Next: The Loop.');
    expect(html()).toMatch(/<input[^>]*aria-label="I have read Docs"[^>]* checked/);
    conversation.readMarks.set('loop', true);
    expect(html()).toContain('That is the whole path.');
  });

  it('Reading path lets notes meet only where they link', () => {
    expect(showWith(path('the loop'))).toMatch(/<p class="words[^"]*">the loop<\/p>/);
    expect(showWith(path('the loop'))).not.toContain('apart');
    expect(showWith(path(null))).toContain('apart');
    expect(showWith(path(null))).not.toContain('class="words');
  });

  it('Passage opens up, when there is something around it', () => {
    const closed = showWith(passage(['Before.'], ['After.']));
    expect(closed).toContain('Show what’s around it');
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).not.toContain('Before.');
    const open = showWith(passage(['Before.'], ['After.']), { choice: 1 });
    expect(open).toMatch(/Before\..*The words\..*After\..*Just the quote/);
    expect(showWith(passage([], []))).not.toContain('aria-expanded');
    expect(closed).toContain('href="/notes/docs#section-why"');
  });

  it('Timeline names each button with its whole date, in UTC, and shows one note', () => {
    const html = showWith(timeline('2026-05-04T00:30:00Z', '2026-06-08T23:30:00Z', '2026-06-09T00:00:00Z'), { choice: 1 });
    expect(html).toMatch(/aria-pressed="false" aria-label="May 4, 2026: Docs"[^>]*>May 4</);
    expect(html).toMatch(/aria-pressed="true" aria-label="Jun 8, 2026: The Loop"[^>]*>Jun 8</);
    expect(html).toMatch(/<div class="off [^"]*"><p[^>]*>May 4, 2026<\/p>.*<div class="svelte-[^"]*"><p[^>]*>June 8, 2026<\/p>/);
    expect(html).toMatch(/In <a href="\/notes\/loop#section-why"[^>]*>\s*The Loop\s*<\/a>/);
    expect(html).not.toContain('isn’t on the line');
    expect(html).not.toContain('class="years');
  });

  it('Timeline goes no further than its ends, and leaves out undated notes', () => {
    const buttons = (choice: number) =>
      [...showWith(timeline('2025-12-30', '2026-01-02', null), { choice }).matchAll(/aria-disabled="(\w+)"[^>]*>(\w+)</g)].map(
        ([, off, label]) => `${label} ${off}`,
      );
    expect(buttons(0)).toEqual(['Earlier true', 'Later false']);
    expect(buttons(1)).toEqual(['Earlier false', 'Later true']);
    const html = showWith(timeline('2025-12-30', '2026-01-02', null), { choice: 2 });
    expect(html).toMatch(/class="undated[^>]*aria-pressed="true"[^>]*><b[^>]*>Last<\/b> <span[^>]*>has no date, so it isn’t on the line/);
    expect(html).toMatch(/class="actions[^"]* off/);
    expect(html).toContain('No date recorded');
    expect(html).toMatch(/class="years[^>]*><span[^>]*>2025<\/span><span[^>]*>2026</);
  });

  it('Timeline puts notes from the same day at the same place, whatever the time', () => {
    const html = showWith(timeline('2026-05-04T01:00:00Z', '2026-05-04T22:00:00Z', '2026-05-09T00:00:00Z'));
    const [first, second, third] = [...html.matchAll(/class="day[^>]*d="(M[^"]*)"/g)].map(([, d]) => d);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it('Timeline still links a note that has no quote', () => {
    const component = timeline('2026-05-04', '2026-06-08', null);
    if (component.use === 'timeline') component.stops[0].quote = null;
    expect(showWith(component)).toMatch(/May 4, 2026<\/p> <h4[^>]*><a href="\/notes\/docs"/);
  });

  it('Steps counts through all parts, each with its own line above', () => {
    const parts: [string | null, ...string[]][] = [[null, 'Plan', 'Build'], ['It would continue:', 'Ship']];
    const first = showWith(steps(...parts));
    expect(first).toMatch(/aria-pressed="true" aria-label="Step 1: Plan"/);
    expect(first).toMatch(/>Next<.*class="pill[^"]* off[^"]*"[^>]*>Back</);
    const end = showWith(steps(...parts), { choice: 2 });
    expect(end).toMatch(/<div class="svelte-[^"]*"><p[^>]*>Step 3 of 3<\/p> <p class="intro[^>]*>It would continue:<\/p>.*Ship/);
    expect(end.match(/class="intro/g)).toHaveLength(1);
    expect(end.match(/class="[^"]*done/g)).toHaveLength(2);
    expect(end).toMatch(/>Start over<.*class="pill[^"]*"[^>]*>Back</);
    expect(end).not.toMatch(/class="pill[^"]* off/);
  });

  it('Map shows the sentence of a link, and says so when there is none', () => {
    const html = showWith(map('the loop'));
    expect(html).toContain('aria-label="Docs links to The Loop: the loop"');
    expect(html).toMatch(/See <strong[^>]*>the loop<\/strong>\./);
    expect(html).not.toContain('don’t link');
    const apart = showWith(map(null));
    expect(apart).toContain('These notes don’t link to each other.');
    expect(apart).not.toContain('Words that link these notes');
  });

  it('Map shows the link that was chosen', () => {
    const component = map('the loop');
    if (component.use === 'map') {
      component.notes.push(last);
      component.connections.push({ sourceSlug: 'last', targetSlug: 'docs', words: 'the docs', sentence: 'See the docs.', wordsStart: 4, section: null });
    }
    const shown = [0, 1].map((choice) => {
      const html = showWith(component, { choice });
      const words = /See <strong[^>]*>([^<]*)/.exec(html)?.[1];
      expect(html).toMatch(new RegExp(`aria-pressed="true" aria-label="[^"]*: ${words}"`));
      return words;
    });
    expect(shown.sort()).toEqual(['the docs', 'the loop']);
  });

  it('come only with a complete answer', () => {
    for (const state of ['writing', 'cut-short', 'stopped'] as const) {
      expect(showWith(passage([], []), { state })).not.toContain('The words.');
    }
  });

  it('keep one live region', () => {
    for (const component of [compare('Cost', 'Speed'), path('the loop'), passage(['Before.'], []), timeline('2026-05-04', '2026-06-08', null), steps([null, 'Plan', 'Build']), map('the loop')]) {
      expect(showWith(component).match(/role="status"|aria-live/g)).toHaveLength(1);
    }
  });

  it('never turn what a note or the model says into HTML', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const note = { ...docs, title: evil };
    const words = quote(evil, { id: '" onclick="alert(1)', title: evil });
    const components: AnswerComponent[] = [
      { use: 'compare', notes: [note, loop], points: ['a', 'b'].map((x) => ({ about: evil + x, quotes: [words, words] })) },
      { use: 'path', stops: [note, loop].map((n) => ({ note: n, why: evil, linkWords: evil })) },
      { use: 'passage', note, quote: words, before: [evil], after: [evil] },
      { use: 'timeline', stops: [note, loop, { ...last, title: evil, publishedAt: null }].map((n) => ({ note: n, quote: words })) },
      { use: 'steps', note, section: words.section, parts: [{ intro: evil, steps: [evil, evil] }] },
      {
        use: 'map',
        notes: [note, loop],
        connections: [{ sourceSlug: 'docs', targetSlug: 'loop', words: evil, sentence: evil, wordsStart: 0, section: words.section }],
      },
    ];
    for (const component of components) {
      const html = showWith(component, { choice: 1 });
      expect(html).toContain('&lt;img');
      expect(html).not.toContain('<img');
      expect(html).not.toContain('" onclick="');
    }
  });
});

describe('used notes', () => {
  it('slide in as empty glass, so their words can be read and pressed from the start', () => {
    const html = show(answered());
    expect(html).toMatch(/<div class="note-pane glass[^>]*><\/div> <div[^>]*><a class="out/);
  });
});

describe('an example answer', () => {
  const EXAMPLE: ExampleAnswer = {
    question: 'Where do I start?',
    answer: 'With **these**.',
    extras: { used: [{ ...SOURCES[0], section: null }], component: null, suggestions: ['And then?'] },
  };
  const asked: string[][] = [];
  const beside = createRawSnippet((used: () => UsedNote[]) => ({
    render: () => {
      asked.push(used().map(({ slug }) => slug));
      return '<i>beside</i>';
    },
  }));
  function showExample(example: ExampleAnswer | 'loading' | null, ...exchanges: Exchange[]) {
    conversation.exchanges = exchanges;
    asked.length = 0;
    return render(ChatPane, { props: { example, beside } }).body.replace(/<!--.*?-->/g, '');
  }

  beforeEach(() => {
    conversation.isLoaded = true;
    return () => (conversation.isLoaded = false);
  });

  it('is marked as one, and gives its notes to the page', () => {
    const html = showExample(EXAMPLE);
    expect(html).toContain('An example');
    expect(html).toContain('Where do I start?');
    expect(html).toContain('<strong>these</strong>');
    expect(html).not.toContain('Delete this conversation now');
    expect(html.match(/role="status"|aria-live/g)).toHaveLength(1);
    expect(asked).toEqual([['docs']]);
    expect(html).toContain('--wait: 400ms'); // seen at rest before its notes slide in
  });

  it('never stands in for the visitor’s own conversation, or for a refused question', () => {
    const html = showExample(EXAMPLE, answered({ sources: [], extras: { used: [{ ...SOURCES[1], section: null }], component: null, suggestions: [] } }));
    expect(html).toContain('Why docs?');
    expect(html).not.toContain('An example');
    expect(html).not.toContain('Where do I start?');
    expect(asked).toEqual([['loop']]);
    expect(html).not.toContain('--wait');

    conversation.limit = 'Come back tomorrow.';
    expect(showExample(EXAMPLE)).not.toContain('Where do I start?');
    expect(asked).toEqual([[]]);
  });

  it('waits, with room kept for it, until it is known that there is no conversation', () => {
    conversation.isLoaded = false;
    const html = showExample(EXAMPLE);
    expect(html).not.toContain('Where do I start?');
    expect(html).toMatch(/class="answers[^"]* settling/);
    conversation.isLoaded = true;
    expect(showExample('loading')).toMatch(/class="answers[^"]* settling/);
    expect(showExample(null)).not.toMatch(/class="answers[^"]* settling/);
  });

  it('gives the page the notes that were found while an answer is being written', () => {
    showExample(null, exchange({ state: 'waiting' }));
    expect(asked).toEqual([['docs', 'loop']]);
  });
});
