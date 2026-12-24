import { afterEach, describe, expect, it, vi } from 'vitest';
import { choosePortfolioText, findNamedApps, findNamedOrganisation, MAX_CHOSEN_CHARACTERS } from './portfolio-choice';
import { checkContent } from './portfolio-content';
import example from './portfolio-content-example.json';

const { content } = checkContent(example);

type Options = Omit<Parameters<typeof choosePortfolioText>[1], 'question'>;

function choose(question: string, options: Options = {}) {
  const choice = choosePortfolioText(content, { question, ...options });
  return { ...choice, ids: choice.sections.map(({ app, section }) => `${app}/${section}`) };
}

const appsOf = (ids: string[]) => [...new Set(ids.map((id) => id.split('/')[0]))];
const exchange = (question: string, answer = 'An answer.') => ({ question, answer });

afterEach(() => vi.unstubAllGlobals());

describe('choosePortfolioText', () => {
  it('gives a named app all the room', () => {
    const { about, ids, text } = choose('What is PigeonCoop?');
    expect(about).toEqual(['pigeoncoop']);
    expect(ids).toHaveLength(5);
    expect(appsOf(ids)).toEqual(['pigeoncoop']);
    expect(text).toContain('[pigeoncoop/overview] PigeonCoop, Overview. Spots: replay.\n');
  });

  it('puts the section that fits the question first', () => {
    expect(choose('What is BFR built with?').ids[0]).toBe('bfr/stack');
    expect(choose('How much does BFR cost to run?').ids[0]).toBe('bfr/scaling');
    expect(choose('Can I install Cloo on a Mac?').ids[0]).toBe('cloo/status');
  });

  it('finds a technology in every app that uses it, and in the resume', () => {
    const { about, ids, text } = choose('Do you know Rust?');
    expect(about).toEqual([]);
    expect(ids[0]).toBe('cv/skills');
    expect(appsOf(ids).sort()).toEqual(['buddy', 'cloo', 'cv', 'pigeoncoop']);
    // Only the lines that say so, of a long section, each with its heading.
    expect(text).toContain('Built with:\nRust crates in the project:');
    expect(text).toContain('The recorder is written in Rust.');
    expect(text).not.toContain('Lost contact is stored as a gap');
  });

  it('knows other words for what the pages say', () => {
    expect(choose('Do you know PostgreSQL?').ids).toContain('bfr/stack');
    expect(choose('Do you know Next.js?').ids).toEqual(choose('Do you know NextJS?').ids);
    expect(choose('Have you built anything with RAG?').ids).toEqual(['glass-atlas/about', 'glass-atlas/stack']);
  });

  it.each([
    ['Where do you work?', ['cv/experience']],
    ['What do you do?', ['cv/experience']],
    ["What's your work experience?", ['cv/experience']],
    ['What did you study?', ['cv/education', 'about/my-path']],
    ['How do you work?', ['about/how-i-work']],
    ['What salary do you want?', ['contact/paths']],
    ["What's your phone number?", ['contact/paths']],
    ['Where can I see your code?', ['contact/paths']],
  ])('%s', (question, expected) => {
    // An open app doesn't change what a question about the author is about.
    expect(choose(question).ids).toEqual(expected);
    expect(choose(question, { place: { app: 'bfr', section: 'overview' } }).ids).toEqual(expected);
  });

  it('takes "this" to be the open app, and its section first', () => {
    const place = { app: 'bfr', section: 'activity' };
    expect(choose('What does this show?', { place })).toMatchObject({ named: [], about: ['bfr'] });
    expect(choose('What does this show?', { place }).ids[0]).toBe('bfr/activity');
    expect(choose('What is this built with?', { place }).ids[0]).toBe('bfr/stack');
    // Even in a conversation about something else.
    expect(choose('What is this?', { place, previous: [exchange('What is Cloo?')] }).about).toEqual(['bfr']);
  });

  it('adds what the open section repeats from another app', () => {
    const { ids } = choose('Tell me more about this', { place: { app: 'about', section: 'my-path' } });
    expect(ids).toEqual(expect.arrayContaining(['about/my-path', 'cv/experience', 'cv/education']));
  });

  it('ignores a place that does not exist', () => {
    expect(choose('What is this?', { place: { app: 'nothing' } }).about).toEqual([]);
    expect(choose('What is this?', { place: { app: 'cloo', section: 'nothing' } }).about).toEqual(['cloo']);
  });

  it('follows the conversation', () => {
    const previous = [exchange('Tell me about Cloo'), exchange('Tell me about BFR'), exchange('Why?')];
    expect(choose("What's it built with?", { previous }).about).toEqual(['bfr']);
    expect(choose('Why did you move it to Cloudflare?', { previous }).about).toEqual(['bfr']);
    expect(choose('And the tests?', { previous }).about).toEqual(['bfr']);
    expect(choose('And the tests?', { previous }).text).toContain('pgTAP database tests');
    expect(choose('Tell me more', { previous }).about).toEqual(['bfr']);
    expect(choose('Do you know Python?', { previous }).about).toEqual([]);
  });

  it('remembers the apps an answer named when the question named none', () => {
    const previous = [exchange('What have you written in Rust?', "PigeonCoop's recorder and all of Cloo.")];
    expect(choose('Tell me about the second one', { previous }).about).toEqual(['pigeoncoop', 'cloo']);
  });

  it('compares with the subject of "it" or "this"', () => {
    const previous = [exchange('What is PigeonCoop?')];
    expect(choose('How does it compare to Cloo?', { previous }).about).toEqual(['pigeoncoop', 'cloo']);
    expect(choose('Is this better than Cloo?', { place: { app: 'buddy' } }).about).toEqual(['buddy', 'cloo']);
    expect(choose('What is Cloo and what does it do?', { previous }).about).toEqual(['cloo']);
  });

  it('leaves room for a second app beside a very long section', () => {
    const { about, ids, text } = choose('Compare how BFR and Weather & Wellness scale');
    expect(about).toEqual(['bfr', 'weather']);
    expect(ids).toEqual(expect.arrayContaining(['bfr/scaling', 'weather/overview', 'weather/stack']));
    expect(text).toContain('[bfr/scaling] BFR, Scaling. Spots: chart, cost. Shortened.\n');
    // Whatever is left out, a line stays whole and keeps its heading.
    const scaling = content.apps.find(({ id }) => id === 'bfr')!.sections.find(({ id }) => id === 'scaling')!;
    const kept = text.split('[bfr/scaling]')[1].split('\n\n[')[0].trimEnd().split('\n').slice(1);
    expect(scaling.text.split('\n').filter((line) => kept.includes(line))).toEqual(kept);
    expect(kept).toContain('Every change:');
  });

  it('gives two long apps equal room', () => {
    const { sections, text } = choose('Compare PigeonCoop and BFR');
    const start = text.indexOf('\n[bfr/');
    expect(sections[0].app).toBe('pigeoncoop');
    expect(start).toBeGreaterThan(0);
    expect(text.length - start).toBeGreaterThan(3500);
  });

  it('looks elsewhere for a word the named app does not have', () => {
    expect(appsOf(choose('Does Cloo use Python?').ids)).toEqual(expect.arrayContaining(['cloo', 'weather', 'cv']));
    expect(appsOf(choose('Does Cloo use Rust?').ids)).toEqual(['cloo']);
  });

  it('gives only the list of apps when nothing fits', () => {
    const { about, sections, text } = choose('What is the best pasta recipe?', { place: { app: 'bfr' } });
    expect(about).toEqual([]);
    expect(sections).toEqual([]);
    for (const { id, label, summary } of content.apps) expect(text).toContain(`- ${id} (${label}): ${summary}`);
  });

  it('gives everything when that fits', () => {
    const small = { ...content, apps: content.apps.filter(({ id }) => ['cv', 'cloo'].includes(id)) };
    const { sections } = choosePortfolioText(small, { question: 'What is the best pasta recipe?' });
    expect(sections).toHaveLength(9);
  });

  it('stays within the limit and makes no request', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const names = content.apps.map(({ label }) => label);
    const questions = [...names, names.join(' and '), 'agent server battle data test game page', '', '?', 'x'.repeat(2000)];
    for (const question of questions) {
      for (const place of [null, { app: 'bfr', section: 'scaling' }]) {
        expect(choose(question, { place }).text.length).toBeLessThanOrEqual(MAX_CHOSEN_CHARACTERS);
      }
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('findNamedApps', () => {
  it.each([
    ["BFR's stack", ['bfr']],
    ['Is Cloo like pigeon coop?', ['cloo', 'pigeoncoop']],
    ['weather and wellness, or Weather & Wellness', ['weather']],
    ['show me your résumé', ['cv']],
    ['buddyless clooless', []],
    ['Tell me about yourself', []],
    ['Tell me about BFR', ['bfr']],
    ['open the about page', ['about']],
    ['Does it resume where I left off?', []],
    ['Do you work from home?', []],
    ['home', ['home']],
  ])('%s', (text, expected) => {
    expect(findNamedApps(content, text)).toEqual(expected);
  });
});

describe('findNamedOrganisation', () => {
  /** A file with only these lines, so that no name can be written in the code. */
  const find = (question: string, ...lines: string[]) => {
    const [app] = content.apps.filter(({ id }) => id === 'cv');
    const sections = [{ ...app.sections[0], text: lines.join('\n') }];
    return findNamedOrganisation({ apps: [{ ...app, sections }] }, question)?.name ?? null;
  };

  it('reads the names from dated entries and headings', () => {
    expect(find('Were you at Northern Survey Co?', 'Jan 2024 - Mar 2025: Analyst, Northern Survey Co, Leduc, AB.')).toBe('Northern Survey Co');
    expect(find('What did you study at Mount Royal?', '2019 – Present: Diploma, Design, Mount Royal, Calgary, AB.')).toBe('Mount Royal');
    expect(find('What does Sleep and Memory do?', 'Sleep and Memory (SAM) lab: Uses it too.')).toBe('Sleep and Memory');
  });

  it('takes nothing from other lines', () => {
    expect(find('The page is slow. Why?', 'The lab: Where it began.')).toBeNull();
    expect(find('What Went live?', '2024 - 2025: Went live')).toBeNull();
    expect(find('Do you know New Units?', '23 Oct 2026: Releases, New Units')).toBeNull();
  });

  it('knows a name of one word from an ordinary word', () => {
    const line = '2024 - 2025: Developer, Square, Calgary, AB.';
    expect(find('Did you like Square?', line)).toBe('Square');
    expect(find('what did you build at square?', line)).toBe('Square');
    expect(find('How do you draw a square?', line)).toBeNull();
  });
});

describe('a question about the portfolio itself', () => {
  it.each(['What is this website built with?', 'How is this portfolio made?', "What's the tech stack of your site?"])(
    'finds nothing for "%s", wherever the visitor is',
    (question) => {
      expect(choose(question).ids).toEqual([]);
      expect(choose(question, { place: { app: 'waypoint', section: 'stack' } }).ids).toEqual([]);
    },
  );

  it('still finds an app that is named', () => {
    expect(choose('What is your site Glass Atlas built with?').ids[0]).toBe('glass-atlas/stack');
    expect(choose('Tell me how BFR is built').ids[0]).toBe('bfr/stack');
  });
});
