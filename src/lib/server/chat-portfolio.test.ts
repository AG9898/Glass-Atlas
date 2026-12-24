import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('./portfolio-content', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./portfolio-content')>()),
  getPortfolioContentWithin: vi.fn(),
}));

import type { Exchange } from './chat-follow-up';
import { asksForPortfolioItself, chooseSource, findPortfolioUse, linkToPortfolio } from './chat-portfolio';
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
    ['How can I reach you?', 'contact'],
    ['Where can I see your code?', 'contact'],
    ["Where is Aden's code?", 'contact'],
    ['Can you show me some of your code, please?', 'contact'],
    ["I'd like to look at your code", 'contact'],
    ['Where can I see your work?', 'projects'],
    ['Can you show me some of your previous work?', 'projects'],
    ["I'd like to look at what you have built", 'projects'],
    ["Show me what you've built", 'projects'],
    ['Do you have any work I can look at?', 'projects'],
    ['What work have you done?', 'projects'],
    ['Take me to your projects', 'projects'],
    ['What is on your portfolio?', 'projects'],
    ['Can I see your skills?', 'cv'],
    ['Who is Aden?', 'about'],
    ["Who's Aden Guo?", 'about'],
    ['Tell me about yourself', 'about'],
  ])('%s goes to the portfolio, whatever the search found', (question, page) => {
    expect(everywhere(question)).toEqual([page, page, page]);
  });

  it('goes there only without notes, or with notes that never use its words, when it is about something else too', () => {
    expect(everywhere('Do you know Rust?')).toEqual(['notes', 'cv', 'cv']);
    expect(everywhere('Do you use MCP servers?')).toEqual(['notes', 'notes', 'cv']);
    expect(everywhere('What is your experience with coding agents?')).toEqual(['notes', 'notes', 'cv']);
    expect(everywhere('What are you interested in?')).toEqual(['notes', 'about', 'about']);
    expect(everywhere('Can I see your projects for agents?')).toEqual(['notes', 'notes', 'projects']);
    expect(everywhere('What work have you done to make agents reliable?')).toEqual(['notes', 'notes', 'projects']);
    expect(everywhere('Tell me about yourself and your agents')).toEqual(['notes', 'notes', 'about']);
  });
});

describe('asking for the portfolio itself', () => {
  it.each([
    'Can I see your portfolio',
    'can i see your portfolio?',
    'Hey Aden, could I please have a look at your portfolio site?',
    'Take me to your portfolio',
    'Can you take me over to your portfolio please',
    'Show me your portfolio',
    'Open your portfolio',
    'Can you open the portfolio?',
    'Go to portfolio',
    'Link to your portfolio',
    'Can you send me a link to your portfolio?',
    'Do you have a link to your portfolio?',
    "What's the link to your portfolio?",
    "What's your portfolio URL?",
    'Where is your portfolio?',
    "Where's Aden's portfolio?",
    'Where can I find your portfolio?',
    'How do I get to your portfolio?',
    'Do you have a portfolio?',
    'Do you have a portfolio I can look at?',
    'Is there a portfolio?',
    "I'd like to see your portfolio",
    "I'm looking for your portfolio",
    'Let me see his portfolio',
    'And your portfolio?',
    'Your portfolio, please',
    'portfolio',
    'Portfolio link',
    'can u show me ur portfolio',
    'Is there somewhere I can see your portfolio?',
    'Is your portfolio online?',
  ])('%s', (question) => {
    expect(asksForPortfolioItself(question)).toBe(true);
  });

  it.each([
    'What is on your portfolio?',
    'What is your portfolio?',
    'Tell me about your portfolio',
    'How did you build your portfolio?',
    'What is your portfolio built with?',
    'Can I see the code of your portfolio?',
    'Can I see your portfolio and your CV?',
    'Is this your portfolio?',
    'Can I see your projects?',
    'What makes a good portfolio?',
    'Do I need a portfolio?',
    'Should I have a portfolio?',
    'Should developers have a portfolio?',
    'Do you have to have a portfolio?',
    'How do I open a portfolio?',
    'Can you look at my portfolio?',
    'Can I see your notes?',
    'Which note is about your portfolio?',
    'Have you written about your portfolio?',
    'What should I put on my portfolio?',
    'Can I see it?',
    '',
  ])('not: %s', (question) => {
    expect(asksForPortfolioItself(question)).toBe(false);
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
    'How do you test your code?',
    'How does your code work?',
    'Do agents write your code?',
    'Can I see how agents write your code?',
    'Can I see your code review process?',
    'Do your agents see your code?',
    "What's the weather like in Calgary?",
    'Is a buddy system good for agents?',
    'Who won the 2022 World Cup?',
    'How do I find a job as a developer?',
    'How can I find good projects to learn from?',
    'Can I see how agents work?',
    'Can you show me your view on documentation?',
    'Who is a good reviewer for agents?',
    'What makes a good portfolio?',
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

  it('go on about the portfolio as a whole after a visitor asked for it', () => {
    const exchanges = [fromPortfolio('Can I see your portfolio?', '', 'My portfolio is at adenguo.com.')];
    expect(everywhere("What's on it?", { exchanges })).toEqual(['home', 'home', 'home']);
    expect(everywhere('Why does documentation matter?', { exchanges })).toEqual(['notes', 'notes', 'notes']);
  });

  it('get to work and projects from the notes too', () => {
    const exchanges = [{ question: 'Why does documentation matter?', answer: 'I saw that.', notes: [] }];
    expect(everywhere('Where can I see your work?', { exchanges })).toEqual(['projects', 'projects', 'projects']);
    expect(everywhere('Who is Aden?', { exchanges })).toEqual(['about', 'about', 'about']);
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

  it('has no page name for the portfolio itself', () => {
    const home = content.apps.find(({ path }) => path === '/')!;
    expect(linkToPortfolio({ content, app: home, isSource: true }, 'Seven projects.')).toEqual({
      url: 'https://adenguo.com/',
      isSource: true,
    });
  });

  it('goes with an answer from notes only when that is about the project too', () => {
    const use = { content, app, isSource: false };
    expect(linkToPortfolio(use, 'I started Glass Atlas to think.')).toEqual({ label: app.label, url, isSource: false });
    expect(linkToPortfolio(use, "I don't have a note on that.")).toBeNull();
  });
});
