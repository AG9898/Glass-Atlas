import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));

import {
  chooseAction,
  chooseLinks,
  comesAlone,
  createIdCheck,
  decideAction,
  listLinks,
  readCommand,
  type GuideAction,
  type GuideQuestion,
} from './guide-actions';
import { choosePortfolioText } from './portfolio-choice';
import { checkContent } from './portfolio-content';
import example from './portfolio-content-example.json';

const { content } = checkContent(example);
const BFR = { app: 'bfr' };
const AFTER_BFR = [{ question: 'What is BFR?', answer: 'A game.' }];

type Options = Partial<GuideQuestion> & { previous?: typeof AFTER_BFR };

function ask(message: string, { previous = [], ...options }: Options = {}) {
  const question = { message, view: 'desktop' as const, hasDesktop: true, place: null, ...options };
  const choice = choosePortfolioText(content, { question: message, place: question.place, previous });
  return { question, choice };
}

function command(message: string, options?: Options) {
  const { question, choice } = ask(message, options);
  return readCommand(content, question, choice.about);
}

describe('commands', () => {
  it.each<[string, object, Options?]>([
    ['open PigeonCoop', { type: 'open', app: 'pigeoncoop' }],
    ['Can you open the BFR window, please?', { type: 'open', app: 'bfr' }],
    ['Open the resume', { type: 'open', app: 'cv' }],
    ["Show me BFR's scaling section", { type: 'open', app: 'bfr', section: 'scaling' }],
    ['open the projects section of your resume', { type: 'open', app: 'cv', section: 'projects' }],
    ['open it', { type: 'open', app: 'bfr' }, { previous: AFTER_BFR }],
    ['go to the links', { type: 'open', app: 'bfr', section: 'links' }, { place: BFR }],
    ['open BFR and Cloo side by side', { type: 'compare', left: { app: 'bfr' }, right: { app: 'cloo' } }],
    ['switch to the page', { type: 'view', view: 'page' }],
    ['Go back to the desktop', { type: 'view', view: 'desktop' }, { view: 'page' }],
    ['show me BFR on the page', { type: 'view', view: 'page', app: 'bfr' }],
    ['show me BFR on the page', { type: 'open', app: 'bfr' }, { view: 'page' }],
    ['close it', { type: 'close', app: 'bfr' }, { place: BFR }],
    ['close Cloo', { type: 'close', app: 'cloo' }, { place: BFR }],
  ])('"%s"', (message, action, options) => {
    expect(command(message, options)?.action).toEqual(action);
  });

  it('switches or closes nothing where it makes no sense, and says so', () => {
    const phone = { view: 'page', hasDesktop: false, place: BFR } as const;
    expect(command('switch to the desktop', phone)).toMatchObject({ action: null, reply: expect.stringMatching(/wider screen/) });
    expect(command('open Cloo on the desktop', phone)?.action).toEqual({ type: 'open', app: 'cloo' });
    expect(command('close it', phone)).toMatchObject({ action: null, reply: expect.stringMatching(/no window/) });
    expect(command('close it', { view: 'page', place: BFR })?.action).toBeNull();
    expect(command('close it')?.action).toBeNull();
    expect(command('switch to the desktop')?.action).toBeNull();
  });

  it.each([
    'What is BFR?',
    'BFR',
    'compare BFR and Cloo',
    'show me how BFR handles cheating',
    'open Photoshop',
    "don't close it",
    'close BFR and open Cloo',
    'How did you open the page to phones?',
    'What does the desktop view do?',
    'Do windows close by themselves?',
  ])('leaves "%s" to the model', (message) => {
    expect(command(message, { place: BFR })).toBeNull();
  });
});

const AFTER_CLOO = [{ question: 'What is Cloo?', answer: 'A terminal.' }];
const COMPARED = [{ question: 'Compare BFR and Cloo', answer: 'One is a game.' }];
const CLOSE_ALL = { type: 'close', all: true };
const HIDE_ALL = { type: 'minimize', all: true };
const TIDY = { type: 'arrange', layout: 'tidy' };
const DARK = { type: 'theme', theme: 'dark' };
const LIGHT = { type: 'theme', theme: 'light' };

describe('requests for the windows and the theme', () => {
  it.each<[string, object, Options?]>([
    ['Close everything please', CLOSE_ALL],
    ['can u close all my windows?', CLOSE_ALL],
    ['close them all', CLOSE_ALL],
    ['close the windows', CLOSE_ALL, { place: BFR }],
    ['shut everything down', CLOSE_ALL],
    ['close BFR and Cloo', { type: 'close', apps: ['bfr', 'cloo'] }],
    ['Could you close both BFR, Cloo and the resume?', { type: 'close', apps: ['bfr', 'cloo', 'cv'] }],
    ['close Weather & Wellness and Waypoint', { type: 'close', apps: ['weather', 'waypoint'] }],
    ['close both', { type: 'close', apps: ['bfr', 'cloo'] }, { previous: COMPARED }],
    ['minimise BFR', { type: 'minimize', apps: ['bfr'] }],
    ['minimize bfr and cloo pls', { type: 'minimize', apps: ['bfr', 'cloo'] }],
    ['minimise it', { type: 'minimize', apps: ['bfr'] }, { place: BFR, previous: AFTER_CLOO }],
    ['minimise it', { type: 'minimize', apps: ['bfr'] }, { previous: AFTER_BFR }],
    ['hide this window', { type: 'minimize', apps: ['bfr'] }, { place: BFR }],
    ['put BFR in the dock', { type: 'minimize', apps: ['bfr'] }],
    ['hide everything', HIDE_ALL],
    ['show me the desktop', HIDE_ALL],
    ['maximise BFR', { type: 'maximize', app: 'bfr' }],
    ['make BFR a bit bigger', { type: 'maximize', app: 'bfr' }],
    ['can you make this bigger?', { type: 'maximize', app: 'bfr' }, { place: BFR }],
    ['Full-screen please', { type: 'maximize', app: 'bfr' }, { place: BFR }],
    ['tidy up', TIDY],
    ['Can you arrange my windows?', TIDY],
    ['organise the windows', TIDY],
    ['clean up the desktop', TIDY],
    ['dark mode', DARK],
    ['turn on dark mode', DARK],
    ['change the theme to dark', DARK],
    ['turn off light mode', DARK],
    ['turn the lights off', DARK],
    ['turn the lights on', LIGHT],
    ['Switch the site to light mode, please', LIGHT],
    ['turn dark mode off', LIGHT],
  ])('"%s"', (message, action, options) => {
    const { reply, ...extras } = command(message, options) ?? {};
    expect(extras).toEqual({ action, links: [] });
    expect(comesAlone(action as GuideAction)).toBe(true);
    // Only saved, for the model. It can't know what came of it.
    expect(reply).toMatch(/^My portfolio was asked to [^.]+\.$/);
  });

  // Each looks like one of the requests above.
  it.each([
    'how do you close a deal?',
    'close the deal',
    'close everything except BFR',
    'close all the other windows',
    'close BFR and Photoshop',
    'close BFR and Cloo and tell me about buddy',
    'which windows are open?',
    'why did everything close?',
    'minimise costs',
    'how did you minimise re-renders in BFR?',
    'hide your email',
    'hide the chat',
    'what is in the dock?',
    'send it to production',
    'how does the desktop work?',
    'what would make BFR bigger?',
    'make the text bigger',
    'make BFR bigger and Cloo smaller',
    'maximise performance',
    'does BFR run in full screen?',
    'exit full screen',
    'tidy code',
    'tidy up your code',
    'how does Cloo arrange its windows?',
    'can Cloo tidy up my windows?',
    'arrange a call',
    'organise your projects',
    'clean up the code',
    'clean up',
    'organise your apps',
    'does BFR have a dark mode?',
    'is there a dark mode?',
    'dark mode in Waypoint',
    'switch Waypoint to dark mode',
    'dark mode or light mode?',
    'is it in dark mode?',
    'change the theme',
    'dark',
    'make light of it',
    'did you turn the lights off?',
    'turn it off',
  ])('leaves "%s" to the model', (message) => {
    expect(command(message, { place: BFR })).toBeNull();
  });

  it('for one app to close keep its words, which the portfolio already knows', () => {
    const closing = command('close it', { place: BFR });
    expect(closing).toEqual({ reply: 'Closing BFR.', action: { type: 'close', app: 'bfr' }, links: [] });
    expect(comesAlone({ type: 'close', app: 'bfr' })).toBe(false);
  });

  it('close the Home window like any other, and nothing when no window is in front', () => {
    const home = { place: { app: 'home' } };
    const closing = { reply: 'Closing Home.', action: { type: 'close', app: 'home' }, links: [] };
    for (const message of ['close it', 'close this', 'close home']) expect(command(message, home)).toEqual(closing);
    expect(command('close home', { place: BFR })).toEqual(closing);

    const nothing = { reply: "There's no window to close here.", action: null, links: [] };
    for (const message of ['close it', 'close this']) expect(command(message)).toEqual(nothing);
    expect(command('close it', { ...home, view: 'page' })).toEqual(nothing);
    expect(command('close home', { ...home, view: 'page', hasDesktop: false })).toEqual(nothing);
  });

  it.each(['close everything', 'close BFR and Cloo', 'minimise it', 'hide everything', 'make it bigger', 'tidy up'])(
    '"%s" gets a sentence and no action where there are no windows',
    (message) => {
      for (const hasDesktop of [true, false]) {
        const { action, reply } = command(message, { view: 'page', hasDesktop, place: BFR }) ?? {};
        expect(action).toBeNull();
        expect(reply).toMatch(/^There are no windows to (close|minimize|maximize|tidy up) on the page\.$/);
      }
    },
  );

  it('change the theme there too, and take someone who asks for the desktop to it', () => {
    expect(command('dark mode', { view: 'page', hasDesktop: false })?.action).toEqual(DARK);
    expect(command('show me the desktop', { view: 'page' })?.action).toEqual({ type: 'view', view: 'desktop' });
  });

  it('say so when nothing is in front, or when only one can be', () => {
    expect(command('minimise it')).toMatchObject({ action: null, reply: "There's no window in front to minimize." });
    expect(command('make it bigger')?.action).toBeNull();
    expect(command('maximise BFR and Cloo')).toMatchObject({ action: null, reply: expect.stringMatching(/^Only one window/) });
  });
});

describe('the live sites', () => {
  const PHONE = { type: 'open', app: 'waypoint', section: 'overview', spot: 'phone' };

  it('open inside their own windows', () => {
    const atlas = { type: 'open', app: 'glass-atlas', section: 'overview' };
    expect(command('Open the live Glass Atlas')).toMatchObject({ action: atlas, reply: 'Here is the live Glass Atlas.' });
    expect(command('show me the real Waypoint')?.action).toEqual(PHONE);
    expect(command('show me the real one', { place: { app: 'waypoint' } })?.action).toEqual(PHONE);
  });

  it.each(['is Waypoint live?', 'open the live BFR', 'how many live players are there?', 'show me real data'])(
    'are not what "%s" asks for',
    (message) => {
      expect(command(message)).toBeNull();
    },
  );

  it('need the place to be in the content file', () => {
    const apps = content.apps.map((app) => ({ ...app, sections: app.sections.map((section) => ({ ...section, spots: [] })) }));
    const { question, choice } = ask('show me the real Waypoint');
    expect(readCommand({ ...content, apps }, question, choice.about)).toBeNull();
  });
});

describe('the action for a question', () => {
  const decide = (message: string, options?: Options) =>
    decideAction(content, message, ask(message, options).choice);
  const choose = (message: string, block: Record<string, unknown> | null, options?: Options) => {
    const { question, choice } = ask(message, options);
    return chooseAction(content, question, choice, block);
  };

  it('is clear when two apps are compared', () => {
    expect(decide('Compare how BFR and Weather & Wellness scale')).toEqual({
      type: 'compare',
      left: { app: 'bfr', section: 'scaling' },
      right: { app: 'weather', section: 'overview' },
    });
    expect(decide('How is this different from PigeonCoop?', { place: { app: 'cloo' } })).toMatchObject({
      left: { app: 'cloo' },
      right: { app: 'pigeoncoop' },
    });
    expect(decide('Compare PigeonCoop, Cloo and buddy')).toBeNull();
    expect(decide('What do BFR and Cloo do?')).toBeNull();
  });

  it.each(['What salary do you want?', 'Are you available in March?', "What's your phone number?", 'How can I contact you?'])(
    'is the contact page for "%s"',
    (message) => {
      expect(decide(message)).toEqual({ type: 'open', app: 'contact', section: 'paths' });
      expect(decideAction({ ...content, apps: [] }, message, ask(message).choice)).toBeNull();
    },
  );

  it('is what the model chose', () => {
    expect(choose('Do you know Rust?', { open: 'cloo/stack' })).toEqual({ type: 'open', app: 'cloo', section: 'stack' });
    expect(choose('Do you know Rust?', { open: '[bfr/scaling/chart]' })).toEqual({ type: 'open', app: 'bfr', section: 'scaling', spot: 'chart' });
    expect(choose('Do you know Rust?', { compare: ['cloo/stack', 'pigeoncoop'] })).toEqual({
      type: 'compare',
      left: { app: 'cloo', section: 'stack' },
      right: { app: 'pigeoncoop' },
    });
    expect(choose('What is BFR?', { open: null })).toBeNull();
    expect(choose('What is BFR?', { covered: false, open: 'bfr/overview' })).toBeNull();
  });

  it.each<[string, Record<string, unknown>]>([
    ['an unknown app', { open: 'photos/overview' }],
    ['an unknown section', { open: 'cv/salary' }],
    ['a word that every object has', { open: 'constructor' }],
    ['an address', { open: 'https://evil.example' }],
    ['a selector', { open: 'cv/skills"]' }],
    ['something that is no text', { open: { app: 'cv' } }],
    ['one app twice', { compare: ['cv/skills', 'cv/projects'] }],
    ['a comparison with something unknown', { compare: ['cv', 'nothing'] }],
    ['a comparison of three', { compare: ['cv', 'bfr', 'cloo'] }],
    ['closing something', { close: 'bfr', type: 'close' }],
    ['another view', { view: 'page' }],
    ['closing everything', { type: 'close', all: true, close: { all: true } }],
    ['minimising something', { type: 'minimize', apps: ['bfr'], minimize: 'bfr' }],
    ['maximising something', { type: 'maximize', app: 'bfr', maximize: 'bfr' }],
    ['tidying up', { type: 'arrange', layout: 'tidy', arrange: 'tidy' }],
    ['a theme', { type: 'theme', theme: 'dark' }],
  ])('is dropped when it names %s', (_, block) => {
    expect(choose('Do you know Rust?', block)).toBeNull();
  });

  it('leaves out only a spot that is unknown', () => {
    expect(choose('Do you know Rust?', { open: 'bfr/scaling/made-up' })).toEqual({ type: 'open', app: 'bfr', section: 'scaling' });
  });

  it('is the best section of the one app asked about when the model gave none that works', () => {
    const stack = { type: 'open', app: 'bfr', section: 'stack' };
    expect(choose('What is BFR built with?', null)).toEqual(stack);
    expect(choose('What is BFR built with?', { open: 'bfr/engine' })).toEqual(stack);
    expect(choose('Do you know Rust?', null)).toBeNull();
    expect(choose('What do BFR and Cloo do?', null)).toBeNull();
  });

  it('is not repeated for what is already in front, unless there is more to show', () => {
    const place = { app: 'bfr', section: 'scaling' };
    expect(choose('How does it scale?', { open: 'bfr/scaling' }, { place })).toBeNull();
    expect(choose('What is BFR?', { open: 'bfr' }, { place })).toBeNull();
    expect(choose('How does it scale?', { open: 'bfr/scaling/chart' }, { place })).toMatchObject({ spot: 'chart' });
    expect(choose('What is it built with?', { open: 'bfr/stack' }, { place })).toMatchObject({ section: 'stack' });
    expect(choose('What is BFR?', { open: 'home' })).toBeNull();
  });

  it('is none when the visitor asked for that', () => {
    expect(choose("Tell me about BFR, but don't open anything", { open: 'bfr/overview' })).toBeNull();
    expect(decide('Compare BFR and Cloo without opening them')).toBeNull();
  });
});

describe('links', () => {
  const notes = [{ slug: 'a-note', title: 'A\nnote' }];
  const pick = (block: Record<string, unknown> | null, answer = 'An answer.', action: Parameters<typeof chooseLinks>[2]['action'] = null) =>
    chooseLinks(content, notes, { action, block, answer });
  const EMAIL = content.links.find(({ id }) => id === 'email');

  it('come from the content file or are published notes', () => {
    expect(pick({ links: ['bfr-site', 'note/a-note', 'bfr-site'] })).toEqual([
      { label: 'Play BFR', url: 'https://rebornbf.com' },
      { label: 'A note', url: 'https://glassatlas.dev/notes/a-note' },
    ]);
    expect(pick({ links: ['https://evil.example', 'note/draft', 'note/../admin', 7, null] })).toEqual([]);
    expect(pick({ links: 'bfr-site' })).toEqual([]);
    expect(pick(null)).toEqual([]);
    expect(pick({ links: content.links.map(({ id }) => id) })).toHaveLength(3);
  });

  it('offer the email address when something is not on here', () => {
    const email = { label: EMAIL?.label, url: EMAIL?.url };
    expect(pick({ covered: false, links: [] })).toEqual([email]);
    expect(pick(null, "That isn't on here. Email me.")).toEqual([email]);
    expect(pick(null, 'That isn’t on here.')).toEqual([email]);
    expect(pick(null, '', { type: 'open', app: 'contact', section: 'paths' })).toContainEqual(email);
  });

  it('leave ordinary words that are also ids alone', () => {
    const check = createIdCheck(content, notes);
    expect(check('Send me an email', false) + check(' or see github.', true)).toBe('Send me an email or see github.');
  });

  it('are listed for the model without an address', () => {
    const list = listLinks(content, notes);
    expect(list).toContain('- bfr-site: Play BFR\n');
    expect(list).toContain('- note/a-note: my blog note "A note"');
    expect(list).not.toMatch(/https:|mailto:/);
  });
});
