import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));

import {
  chooseAction,
  chooseLinks,
  createIdCheck,
  decideAction,
  listLinks,
  readCommand,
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
    expect(command('close everything', { place: BFR })?.action).toBeNull();
    expect(command('close BFR and Cloo')?.action).toBeNull();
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
