import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('./portfolio-content', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./portfolio-content')>()),
  getPortfolioContentWithin: vi.fn(),
}));

import type { Exchange } from './chat-follow-up';
import { chooseSource, findPortfolioUse, linkToPortfolio } from './chat-portfolio';
import type { PublishedNoteText } from './db/notes';
import example from './portfolio-content-example.json';
import { checkContent, getPortfolioContentWithin } from './portfolio-content';

const { content } = checkContent(example);

const note = (slug: string, fields: Partial<PublishedNoteText> = {}): PublishedNoteText => ({
  slug,
  title: 'A note',
  takeaway: 'Something about agents.',
  category: null,
  publishedAt: null,
  body: 'I build agents, and test them.',
  ...fields,
});
/** One is about Glass Atlas, one about PigeonCoop, and one only mentions Cloo and links to it. */
const NOTES = [
  note('inspiration', { body: 'I wanted Glass Atlas to be a home for notes. Glass Atlas is where I think.' }),
  note('watching', { title: 'Watching agents in PigeonCoop' }),
  note('terminal', { body: 'I also run [Cloo](https://github.com/AG9898/cloo) there.\n\n```sh\ncloo start\n```' }),
  note('stack', { body: 'This site uses MCP servers.' }),
];

type Found = Parameters<typeof chooseSource>[2];

/** Where a question goes: "notes", "bfr" for the portfolio, or "notes + bfr" for a possible link. */
function lane(question: string, tier: Found['tier'], { notes = NOTES, exchanges = [], hasOpenNote = false }: Partial<Found> = {}) {
  const previous = exchanges[exchanges.length - 1] ?? null;
  const choice = chooseSource(content, question, { tier, notes, exchanges, previous, hasOpenNote });
  if (!choice) return 'notes';
  return choice.isSource ? choice.app.id : `notes + ${choice.app.id}`;
}

const TIERS = ['high', 'borderline', null] as const;
const everywhere = (question: string, found?: Partial<Found>) => TIERS.map((tier) => lane(question, tier, found));

describe('questions about the author', () => {
  it.each([
    ['What projects have you built?', 'projects'],
    ['What are your side projects?', 'projects'],
    ['Where do you work?', 'cv'],
    ['Where does Aden work?', 'cv'],
    ['What do you do for a living?', 'cv'],
    ['What did you study?', 'cv'],
    ['What are your skills?', 'cv'],
    ['Can I see your resume?', 'cv'],
    ['How can I contact you?', 'contact'],
    ['What salary do you want?', 'contact'],
    ['Are you available for freelance work?', 'contact'],
    ['Are you open to new roles?', 'contact'],
    ['When can you start?', 'contact'],
    ['Can I hire you to build agents?', 'contact'],
  ])('%s goes to the portfolio, whatever the search found', (question, page) => {
    expect(everywhere(question)).toEqual([page, page, page]);
  });

  it('goes there only without notes, or with notes that never use its words, when it is about something else too', () => {
    expect(everywhere('Do you know Rust?')).toEqual(['notes', 'cv', 'cv']);
    expect(everywhere('Do you use MCP servers?')).toEqual(['notes', 'notes', 'cv']);
    expect(everywhere('What is your experience with coding agents?')).toEqual(['notes', 'notes', 'cv']);
    expect(everywhere('Who is Aden?')).toEqual(['notes', 'about', 'about']);
  });
});

describe('questions for the notes', () => {
  it.each([
    'What inspired you to start this site?',
    'How has your thinking about agents changed over time?',
    'What are your thoughts on agents?',
    'What do you think about memory?',
    'How do you test agents?',
    'What skills do your agents use?',
    'How do you write a good skill?',
    'Should I hire junior developers or use agents?',
    'What is a good salary for a developer?',
    'What company data should an agent see?',
    'Can your agent send email?',
    "What's the weather like in Calgary?",
    'Is a buddy system good for agents?',
    'Who won the 2022 World Cup?',
  ])('%s never goes to the portfolio', (question) => {
    expect(everywhere(question)).toEqual(['notes', 'notes', 'notes']);
  });

  it('includes everything about what I wrote, and about the open note', () => {
    expect(everywhere('Have you written about BFR?')).toEqual(['notes + bfr', 'notes + bfr', 'notes']);
    expect(everywhere('Which note is about your projects?')).toEqual(['notes', 'notes', 'notes']);
    const exchanges = [fromPortfolio('Tell me about BFR', 'bfr')];
    expect(everywhere('What is this note about?', { exchanges, hasOpenNote: true })).toEqual(['notes', 'notes', 'notes']);
    expect(everywhere('Can you summarise this?', { exchanges, hasOpenNote: true })).toEqual(['notes', 'notes', 'notes']);
  });
});

describe('a question that names a project', () => {
  it.each([
    ['Tell me about BFR', 'bfr'],
    ['What is Waypoint?', 'waypoint'],
    ['What is buddy?', 'buddy'],
    ['Tell me about Weather & Wellness', 'weather'],
  ])('%s goes to the portfolio when no note is about it', (question, id) => {
    expect(everywhere(question)).toEqual([id, id, id]);
  });

  it('does so too when the notes only mention it, or link to it', () => {
    expect(everywhere('What is Cloo?')).toEqual(['cloo', 'cloo', 'cloo']);
    expect(everywhere('PigeonCoop vs Cloo')).toEqual(['pigeoncoop', 'pigeoncoop', 'pigeoncoop']);
  });

  it('stays with the notes that are about it', () => {
    expect(everywhere('Why did you build Glass Atlas?')).toEqual([
      'notes + glass-atlas',
      'notes + glass-atlas',
      'glass-atlas',
    ]);
    expect(lane('What is PigeonCoop?', 'borderline')).toBe('notes + pigeoncoop');
  });

  it('asks the portfolio what it is built with, unless a note covers that well', () => {
    expect(everywhere('What is Glass Atlas built with?')).toEqual(['notes + glass-atlas', 'glass-atlas', 'glass-atlas']);
  });
});

describe('a question that names an employer, a university or a lab', () => {
  it.each([
    ['What did you build at Canada West Land?', 'cv'],
    ['tell me about canada west land', 'cv'],
    ['What did you learn at the University of Calgary?', 'cv'],
    ['What did you do at gongcha?', 'cv'],
    ['What is the Interhemispheric Transfer Time study?', 'weather'],
  ])('%s goes to the page that names it, whatever the search found', (question, page) => {
    expect(everywhere(question)).toEqual([page, page, page]);
  });

  it('also does so in a conversation about a project', () => {
    const exchanges = [fromPortfolio('Tell me about BFR', 'bfr')];
    expect(everywhere('And at Canada West Land?', { exchanges })).toEqual(['cv', 'cv', 'cv']);
  });

  it('stays with the notes that are about it, and with questions about what I wrote', () => {
    const notes = [note('work', { title: 'A year at Canada West Land' })];
    expect(everywhere('What did you build at Canada West Land?', { notes })).toEqual(['notes', 'notes', 'cv']);
    expect(everywhere('Have you written about Canada West Land?')).toEqual(['notes', 'notes', 'notes']);
  });

  it.each(['Who owns the land in the west of Canada?', 'Is Calgary a good place to live?', 'Does every lab need an agent?'])(
    '%s only has some of its words',
    (question) => {
      expect(everywhere(question)).toEqual(['notes', 'notes', 'notes']);
    },
  );
});

function fromPortfolio(question: string, path: string, answer = 'I built BFR on my own.'): Exchange {
  return { question, answer, notes: [], portfolioUrl: `https://adenguo.com/${path}` };
}

describe('follow-ups', () => {
  const bfr = { exchanges: [fromPortfolio('Tell me about BFR', 'bfr')] };

  it('go on about the project of an answer from the portfolio', () => {
    expect(everywhere('What is it built with?', bfr)).toEqual(['bfr', 'bfr', 'bfr']);
    expect(everywhere('What was your role in it?', bfr)).toEqual(['bfr', 'bfr', 'bfr']);
    expect(everywhere('Tell me more', bfr)).toEqual(['bfr', 'bfr', 'bfr']);
    expect(lane('How many players does it have?', 'borderline', bfr)).toBe('bfr');
  });

  it('go on about work after an answer about work', () => {
    const exchanges = [fromPortfolio('Where do you work?', 'cv', 'At Canada West Land.')];
    expect(lane('Tell me more', null, { exchanges })).toBe('cv');
  });

  it('leave the portfolio for a new subject, or for what I think', () => {
    expect(everywhere('What do you think about context windows?', bfr)).toEqual(['notes', 'notes', 'notes']);
    expect(lane('How does that compare with your view on documentation?', 'borderline', bfr)).toBe('notes');
    expect(lane('How many agents does it take?', 'high', bfr)).toBe('notes');
  });

  it('stay with the notes after an answer from the notes', () => {
    const exchanges = [{ question: 'Why does documentation matter?', answer: 'I saw that in Glass Atlas.', notes: [] }];
    expect(everywhere('What is it built with?', { exchanges })).toEqual(['notes', 'notes', 'notes']);
    expect(everywhere('Tell me more', { exchanges })).toEqual(['notes', 'notes', 'notes']);
  });
});

it.each([
  ['Why does documentation matter?', false, 0],
  ['What is this note about?', true, 0],
  ['Tell me more about that note', false, 0],
  ['Where do you work?', false, 1500],
  ['Tell me more', false, 1500],
])('"%s" waits for the content file only if the notes may not answer it', async (message, hasOpenNote, wait) => {
  vi.mocked(getPortfolioContentWithin).mockClear().mockResolvedValue(null);
  const exchanges = [fromPortfolio('Tell me about BFR', 'bfr')];
  const found = { tier: 'high' as const, notes: NOTES, exchanges, previous: exchanges[0], hasOpenNote };
  expect(await findPortfolioUse(message, found)).toBeNull();
  expect(vi.mocked(getPortfolioContentWithin).mock.calls).toEqual([[wait]]);
});

it('chooses nothing for a page the content file no longer has', () => {
  const apps = content.apps.filter(({ id }) => id !== 'cv');
  const found = { tier: null, notes: [], exchanges: [], previous: null, hasOpenNote: false };
  expect(chooseSource({ ...content, apps }, 'Where do you work?', found)).toBeNull();
});

describe('the link', () => {
  const app = content.apps.find(({ id }) => id === 'glass-atlas')!;
  const url = `https://adenguo.com${app.path}`;

  it('goes with every answer from the portfolio', () => {
    expect(linkToPortfolio({ content, app, isSource: true }, 'It has two parts.')).toEqual({ label: app.label, url, isSource: true });
  });

  it('goes with an answer from notes only when that is about the project too', () => {
    const use = { content, app, isSource: false };
    expect(linkToPortfolio(use, 'I started Glass Atlas to think.')).toEqual({ label: app.label, url, isSource: false });
    expect(linkToPortfolio(use, "I don't have a note on that.")).toBeNull();
  });
});
