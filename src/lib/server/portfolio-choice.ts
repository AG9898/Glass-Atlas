import { FILLER, type Exchange } from './chat-follow-up';
import type {
  PortfolioApp,
  PortfolioContent,
  PortfolioPlace,
  PortfolioSection,
  PortfolioSectionRef,
} from './portfolio-content';

// Which parts of the content file go in the prompt. Done in code, from the words
// alone: asking a model or embedding the question would add a request to every message.

/**
 * About 2,500 tokens, index included. The whole file is about 14,000, which the free
 * models read slowly and use badly. This holds BFR's two longest sections together,
 * or everything about any other project.
 */
export const MAX_CHOSEN_CHARACTERS = 10_000;

/** For a section of an app the question isn't about, so that several apps fit. */
const MAX_ASIDE = 1700;
/** With more matching sections than this, only their matching lines are used. */
const MANY_MATCHES = 3;
/** Less than this of a section is no use. */
const MIN_EXCERPT = 300;
/** A section that matches far worse than the best one is a coincidence. */
const MIN_SHARE_OF_BEST = 0.35;
/** "Compare them" can mean three apps. A longer list wasn't about any of them. */
const MAX_REMEMBERED_APPS = 3;
/** "And the tests?" goes on about the last subject. */
const SHORT_QUESTION_WORDS = 3;

/** These describe the author, not a project, so a question that names one is rarely only about it. */
export const GENERAL_APPS = new Set(['home', 'projects', 'about', 'contact', 'cv']);
/** Names that are ordinary words. They count after one of the words below, or before "page". */
const ORDINARY_NAMES = new Set(['about', 'home', 'resume']);

/** Words that find nothing useful here, besides those that say nothing anywhere. */
const IGNORED = new Set([
  ...FILLER,
  ...`aden guo app apps use used uses using build building builds built make makes making made write written done
  ship shipped want wanted need handle thing things anything something everything anyone ever people
  good best great better big biggest hard easy fast long new favourite favorite look looking
  open opens opened close closes closed think thinking prefer
  compare compared comparison versus vs difference differences different similar`.split(/\s+/),
]);

const ASKS_FOR_CONTACT =
  /\b(contact|e ?mail|phone number|linkedin|hire|hiring|salary|compensation|availability|freelance|interview|get in touch|reach (you|out))\b|\bare you (available|open|looking|free)\b|\b(how much|what) do you (charge|earn|make|cost)\b/;

type Topic = {
  asks: RegExp;
  places: PortfolioSectionRef[];
  /** The app to continue at, for a topic that is about the author and nothing else. */
  page?: string;
};

/** What a question is after when its words aren't the ones the pages use. */
const TOPICS: Topic[] = [
  {
    asks: /\b(jobs?|career|employ(er|ed|ment)|(work|professional) (history|experience)|company|day job|current role|your (role|experience|background))\b|\b(where|who) (do|did|have|are) you (currently )?work|\bwhat do you do( now| currently| today| these days| at work| for (work|a living))?$/,
    places: [{ app: 'cv', section: 'experience' }],
    page: 'cv',
  },
  {
    asks: /\b(degree|university|college|school|education|graduated?|qualifications?)\b|\byou (study|studied|major)\b|\byour (studies|major|background)\b/,
    places: [
      { app: 'cv', section: 'education' },
      { app: 'about', section: 'my-path' },
    ],
    page: 'cv',
  },
  {
    asks: /\b(skills?|(programming )?languages?|technologies|tech stack)\b|\b(do|can) you (know|use|code|program)\b|\bare you good (at|with)\b|\bis (he|aden) good (at|with)\b|\byou (ever )?(used|worked with)\b|\b(experience|familiar|comfortable) with\b/,
    places: [{ app: 'cv', section: 'skills' }],
    page: 'cv',
  },
  {
    asks: ASKS_FOR_CONTACT,
    places: [{ app: 'contact', section: 'paths' }],
    page: 'contact',
  },
  {
    // Says which projects have public source. "How do you test your code?" doesn't ask for that.
    asks: /\b(git ?hub|open source|source code|repos?|repositor(y|ies))\b|\bthe code\b|\b(where( is)?|see|find|view|browse|share|show me|look (at|through)|link to)( (some|any|more))?( of)? your code\b|\byour code public\b|^your code$/,
    places: [{ app: 'contact', section: 'paths' }],
    page: 'contact',
  },
  {
    asks: /\b(projects|portfolio|your( best| own| past| previous| recent| latest| other)? work(?! (experience|history))|work (have you|you( ve| have)?) done|do you have (any|some) work)\b|\b(what|anything|something|things?)\b(?=.*\byou( ve| have)? (built|made|shipped|worked on)\b)/,
    places: [
      { app: 'projects', section: 'all' },
      { app: 'cv', section: 'projects' },
    ],
    page: 'projects',
  },
  {
    // The numbers are in the resume.
    asks: /\b(biggest|proud(est)?|most (popular|impressive|successful)|impact|achievements?|accomplishments?)\b|\bhow many (people|users)\b/,
    places: [
      { app: 'cv', section: 'projects' },
      { app: 'cv', section: 'experience' },
    ],
    page: 'projects',
  },
  {
    asks: /\b(about (you|yourself|aden)|who are you|who is aden|introduce yourself|interests? you|interested in)\b/,
    places: [
      { app: 'about', section: 'about' },
      { app: 'about', section: 'my-path' },
    ],
    page: 'about',
  },
  {
    // Glass Atlas describes its search without these words.
    asks: /\b(rag|retrieval|chat ?bots?|llms?|embeddings?|semantic search)\b/,
    places: [
      { app: 'glass-atlas', section: 'about' },
      { app: 'glass-atlas', section: 'stack' },
    ],
  },
  {
    asks: /\bhow (do|did) you (like to )?(work|approach|build things)\b|\byour (process|approach|workflow|way of working)\b/,
    places: [{ app: 'about', section: 'how-i-work' }],
  },
];

const ASKS_HOW_IT_IS_MADE =
  /\b(built|made|written|build|runs?|run) (with|in|on|using)\b|\b(tech|technolog(y|ies)|stack|framework|architecture|languages?|under the hood|host(ed|ing)?)\b|\bhow (is|was|does|did) .*\b(built|made|work|build)\b|\bhow (.* )?(is|was|it) (built|made)\b/;

/** Sections that answer these for whichever app the question is about. */
const APP_TOPICS: { asks: RegExp; sections: string[] }[] = [
  {
    asks: ASKS_HOW_IT_IS_MADE,
    sections: ['stack'],
  },
  {
    asks: /\b(code|repo|repository|open source|download|install|link|website)\b/,
    sections: ['links', 'status'],
  },
];

/** A visitor's word, and the one the pages use. */
const SYNONYMS = new Map(
  [
    ['postgresql', 'postgres'],
    ['mac', 'macos'],
    ['mobile', 'phone'],
    ['iphone', 'phone'],
    ['android', 'phone'],
    ['cheat', 'replay'],
  ].map(([typed, written]) => [stem(typed), stem(written)]),
);

/** The portfolio doesn't say how it was made itself. Its words would only find how the projects were. */
const POINTS_AT_THE_SITE = /\b(this|your) (web ?site|site|web ?page|portfolio)\b/;

const COMPARES = /\b(compared?|comparison|versus|vs|differen(t|ce|ces)|differs?|similar|better|than|side by side)\b/;
const COMPARED_SECTIONS = ['overview', 'about', 'stack'];

const POINTS_AT_SCREEN = /\bthis\b(?! (site|website|portfolio|week|month|year)\b)|\blooking at\b/;
const POINTS_BACK =
  /\b(it|its|they|them|their|these|those|both|former|latter)\b|\bthat$|\bthe (app|game|project|code|source|repo|repository|demo)\b|\b(that|which|first|second|third|last|other) (one|app|project|game|site)\b/;

export type PortfolioChoice = {
  /** For the prompt: an index of every app, then the chosen text. Evidence, never instructions. */
  text: string;
  /** Apps the question names, in its order. */
  named: string[];
  /** Apps the question is about: those it names, and those that "this" or "it" stands for. */
  about: string[];
  /** The sections in `text`, in the same order. Empty when nothing fits the question. */
  sections: PortfolioSectionRef[];
};

type Question = {
  question: string;
  /** Where the visitor is on the portfolio. */
  place?: PortfolioPlace | null;
  /** The conversation so far, oldest first. */
  previous?: Pick<Exchange, 'question' | 'answer'>[];
};

export function choosePortfolioText(
  content: PortfolioContent,
  { question, place, previous = [] }: Question,
): PortfolioChoice {
  const index = describeApps(content);
  const named = findNamedApps(content, question);
  const openPlace = place && content.apps.some(({ id }) => id === place.app) ? place : null;
  const about = findSubjects(content, { question, named, place: openPlace, previous });

  const all = content.apps.flatMap((app) => app.sections.map((section) => ({ app, section })));
  const isComplete = index.length + sum(all.map(({ app, section }) => write(app, section).length)) <= MAX_CHOSEN_CHARACTERS;
  let chosen: Chosen[] = [];
  if (named.length > 0 || !asksHowTheSiteIsMade(question)) {
    chosen = isComplete
      ? all.map(({ app, section }) => ({ app, section, text: write(app, section) }))
      : chooseSections(content, { question, about, place: openPlace, room: MAX_CHOSEN_CHARACTERS - index.length });
  }

  return {
    text: [index, ...chosen.map(({ text }) => text)].join(''),
    named,
    about,
    sections: chosen.map(({ app, section }) => ({ app: app.id, section: section.id })),
  };
}

// ---------------------------------------------------------------------------
// What the question is about
// ---------------------------------------------------------------------------

/** Lowercase words with single spaces: "BFR's résumé?" becomes " bfr resume ". */
export function normalize(text: string): string {
  const words = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/['’]s\b/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ');
  return ` ${words.trim()} `;
}

export function asksToCompare(question: string): boolean {
  return COMPARES.test(normalize(question));
}

/** How to reach the author, or what only they can say: pay, and when they are free. */
export function asksForContact(question: string): boolean {
  return ASKS_FOR_CONTACT.test(normalize(question));
}

export function asksHowItIsMade(question: string): boolean {
  return ASKS_HOW_IT_IS_MADE.test(normalize(question));
}

/**
 * For a question about the author's work, studies, skills or how to reach them: the app that is about
 * that, and the words of the question that aren't. Null for any other question. It goes by the words
 * alone, so "skills" for agents count too: the caller has to look at `rest`.
 */
export function findAuthorTopic(question: string): { page: string; rest: string[] } | null {
  const words = normalize(question).trim();
  const matching = TOPICS.filter(({ asks, page }) => page && asks.test(words));
  const topic = matching.find(({ page }) => page === 'contact' && asksForContact(question)) ?? matching[0];
  if (!topic?.page) return null;
  const rest = matching.reduce((left, { asks }) => left.replace(asks, ' '), words);
  return { page: topic.page, rest: rest.split(' ').filter((word) => word !== '' && !FILLER.has(word)) };
}

function asksHowTheSiteIsMade(question: string): boolean {
  const words = normalize(question).trim();
  return POINTS_AT_THE_SITE.test(words) && ASKS_HOW_IT_IS_MADE.test(words);
}

/** Ids of the apps a text names, in the order it first names them. */
export function findNamedApps(content: Pick<PortfolioContent, 'apps'>, text: string): string[] {
  const words = normalize(text);
  return content.apps
    .map(({ id, label, names }) => {
      const positions = [label, ...names].map((name) => findName(words, normalize(name)));
      return { id, position: Math.min(...positions.filter((position) => position >= 0)) };
    })
    .filter(({ position }) => position !== Infinity)
    .sort((a, b) => a.position - b.position)
    .map(({ id }) => id);
}

function findName(words: string, name: string): number {
  if (!name.trim()) return -1;
  if (!ORDINARY_NAMES.has(name.trim())) return words.indexOf(name);
  if (words === name) return 0;
  return words.search(
    new RegExp(
      `(?<= (open|close|show|see|the|your|my|a|aden))${name}(?!(it|me|you|how|what|this|that) )|${name}(?=(page|window|section|app) )`,
    ),
  );
}

/** "Dec 2025 - Present: GIS Technologist, Canada West Land, Calgary, AB.", as in the resume. */
const DATED_ENTRY = /^(?:\p{L}{3,9} )?\d{4} [-–] (?:(?:\p{L}{3,9} )?\d{4}|Present): (.+)$/u;
const CITY_AND_PROVINCE = /, [^,]+, [A-Z]{2}$/;
/** "Yonsei University Department of Psychology, Seoul: Runs the misokinesia study." */
const ORGANISATION_HEADING =
  /^([^:,.]*\b(?:[Uu]niversity|[Cc]ollege|[Ii]nstitute|[Dd]epartment|[Ll]ab|[Ll]aboratory)\b[^:,.]*)[^:.]*: /;
/** So that a heading such as "The lab" isn't one. */
const TWO_CAPITALS = /^\p{Lu}.* \p{Lu}/u;

type Organisation = { name: string; app: string };

/** Where the author worked, studied or built something, as the content file's own lines name them. */
function listOrganisations({ apps }: Pick<PortfolioContent, 'apps'>): Organisation[] {
  return apps.flatMap(({ id, sections }) =>
    sections
      .flatMap(({ text }) => text.split('\n'))
      .flatMap((line) => readEmployerOrSchool(line) ?? readHeading(line) ?? [])
      .map((name) => ({ name, app: id })),
  );
}

function readEmployerOrSchool(line: string): string | null {
  const entry = DATED_ENTRY.exec(line)?.[1].replace(/\.$/, '').replace(CITY_AND_PROVINCE, '') ?? '';
  const [, ...afterTitle] = entry.split(', ');
  return afterTitle.pop() ?? null;
}

function readHeading(line: string): string | null {
  const heading = ORGANISATION_HEADING.exec(line)?.[1].replace(/ \([^)]*\)/g, '').replace(/ [Ll]ab(oratory)?$/, '');
  return heading && TWO_CAPITALS.test(heading) ? heading : null;
}

/**
 * The first employer, university or lab in the content file that a question names, with the app that
 * says so. Only a full name counts. One of a single word can be an ordinary word too, so it has to be
 * written with its capital, or stand after "at", "for" or "from".
 */
export function findNamedOrganisation(content: Pick<PortfolioContent, 'apps'>, question: string): Organisation | null {
  const words = normalize(question);
  const isNamed = ({ name }: Organisation) => {
    const own = normalize(name);
    if (!own.trim() || !words.includes(own)) return false;
    return own.trim().includes(' ') || question.includes(name) || new RegExp(` (at|for|from)${own}`).test(words);
  };
  return listOrganisations(content).find(isNamed) ?? null;
}

function findSubjects(
  content: PortfolioContent,
  { question, named, place, previous }: Required<Question> & { named: string[] },
): string[] {
  const words = normalize(question).trim();
  const onScreen = place && place.app !== 'home' ? [place.app] : [];
  const pointsAtScreen = POINTS_AT_SCREEN.test(words);
  const pointsBack = POINTS_BACK.test(words);

  if (named.length > 0) {
    // "How does it compare to Cloo?" is about two apps, "what is Cloo and what does it do?" about one.
    if (named.length > 1 || !COMPARES.test(words) || !(pointsAtScreen || pointsBack)) return named;
    const others = pointsAtScreen && onScreen.length > 0 ? onScreen : findRemembered(content, previous);
    return unique([...(others.length > 0 ? others : onScreen), ...named]);
  }

  const remembered = findRemembered(content, previous);
  if (pointsAtScreen && onScreen.length > 0) return onScreen;
  if (pointsAtScreen || pointsBack) return remembered.length > 0 ? remembered : onScreen;
  if (TOPICS.some(({ asks }) => asks.test(words))) return [];
  if (words.split(' ').length <= SHORT_QUESTION_WORDS && remembered.length > 0) return remembered;
  if (readTerms(question).length > 0) return [];
  return remembered.length > 0 ? remembered : onScreen;
}

/** The apps last talked about: in the newest question that names one, or else its answer. */
function findRemembered(content: PortfolioContent, previous: Pick<Exchange, 'question' | 'answer'>[]): string[] {
  for (const { question, answer } of [...previous].reverse()) {
    for (const text of [question, answer]) {
      const apps = findNamedApps(content, text).filter((id) => !GENERAL_APPS.has(id));
      if (apps.length > 0) return apps.slice(0, MAX_REMEMBERED_APPS);
    }
  }
  return [];
}

// ---------------------------------------------------------------------------
// Choosing sections
// ---------------------------------------------------------------------------

type Candidate = { app: PortfolioApp; section: PortfolioSection; terms: Set<string>; score: number };
type Chosen = { app: PortfolioApp; section: PortfolioSection; text: string };

function chooseSections(
  content: PortfolioContent,
  {
    question,
    about,
    place,
    room,
  }: { question: string; about: string[]; place: PortfolioPlace | null; room: number },
): Chosen[] {
  const words = normalize(question).trim();
  const topics = TOPICS.filter(({ asks }) => asks.test(words));
  const apps = about.flatMap((id) => content.apps.filter((app) => app.id === id));

  // A word that already led to an app or a topic would only find coincidences, like "study" in Weather & Wellness.
  const used = new Set(
    [
      ...apps.flatMap(({ label, names }) => [label, ...names]),
      ...topics.map(({ asks }) => asks.exec(words)?.[0] ?? ''),
    ].flatMap(readTerms),
  );
  const asked = readTerms(question).filter((term) => !used.has(term));
  const terms = new Set(asked.flatMap((term) => [term, SYNONYMS.get(term) ?? term]));
  const scored = scoreSections(content, terms);
  const chosen: Chosen[] = [];

  function add({ app, section }: Pick<Candidate, 'app' | 'section'>, limit: number, onlyMatches = false): number {
    if (chosen.some((other) => other.section === section)) return 0;
    const text = write(app, section, { limit: Math.min(limit, room), terms, onlyMatches });
    if (!text) return 0;
    chosen.push({ app, section, text });
    room -= text.length;
    return text.length;
  }

  // Sections of other apps that the one on screen repeats. Their text isn't in its own.
  const onScreen = place && about.includes(place.app) && scored.find(({ app, section }) => isAt(place, app, section));
  const repeated = onScreen ? onScreen.section.alsoShows.filter(({ app }) => app !== onScreen.app.id) : [];

  for (const { app, section } of [...topics.flatMap(({ places }) => places), ...repeated]) {
    const candidate = scored.find((other) => other.app.id === app && other.section.id === section);
    if (candidate) add(candidate, MAX_ASIDE);
  }

  // About a project, only the words it doesn't have are looked for in the others: "does Cloo use Python?"
  const isAboutProjects = apps.length > 0 && apps.every(({ id }) => !GENERAL_APPS.has(id));
  const known = new Set(scored.filter(({ app }) => apps.includes(app)).flatMap((own) => [...own.terms]));
  const wanted = isAboutProjects ? new Set([...terms].filter((term) => !known.has(term))) : terms;
  const elsewhere = pickElsewhere(
    scoreSections(content, wanted).filter(({ app }) => !apps.includes(app)),
    place,
  );
  let left = Math.floor(room / (apps.length + 1));
  if (apps.length === 0) left = room;
  for (const candidate of elsewhere) left -= add(candidate, Math.min(left, MAX_ASIDE), elsewhere.length > MANY_MATCHES);

  // Every app gets an equal part of the room, and a small one leaves the rest of its part to the others.
  const smallestFirst = apps
    .map((app) => ({ app, size: sum(app.sections.map((section) => write(app, section).length)) }))
    .sort((a, b) => a.size - b.size);
  smallestFirst.forEach(({ app }, index) => {
    let part = Math.floor(room / (smallestFirst.length - index));
    const own = scored.filter((candidate) => candidate.app === app);
    for (const candidate of orderForApp(own, words, place)) part -= add(candidate, part);
  });

  // In the order of the question, with an app's sections together.
  const order = (id: string) => (about.includes(id) ? about.indexOf(id) : about.length);
  return chosen.sort((a, b) => order(a.app.id) - order(b.app.id));
}

function isAt(place: PortfolioPlace, app: PortfolioApp, section: PortfolioSection): boolean {
  return place.app === app.id && place.section === section.id;
}

/** What the question asks for, then the section on screen, then as on the page. */
function orderForApp(candidates: Candidate[], words: string, place: PortfolioPlace | null): Candidate[] {
  const asked = APP_TOPICS.filter(({ asks }) => asks.test(words)).flatMap(({ sections }) => sections);
  const compared = COMPARES.test(words) ? COMPARED_SECTIONS : [];
  // A match is worth more than 1, so the numbers below it only decide between sections without one.
  const rank = ({ app, section, score }: Candidate) => {
    if (asked.includes(section.id)) return 1000 + score;
    if (score > 0) return score;
    if (place && isAt(place, app, section)) return 0.9;
    return compared.includes(section.id) ? 0.5 : 0;
  };
  return [...candidates].sort((a, b) => rank(b) - rank(a));
}

/** The best matches, one app after another rather than one app's sections first. */
function pickElsewhere(candidates: Candidate[], place: PortfolioPlace | null): Candidate[] {
  const best = Math.max(0, ...candidates.map(({ score }) => score));
  const picked: Candidate[] = [];
  let rest = candidates.filter(({ score }) => score > 0 && score >= best * MIN_SHARE_OF_BEST);
  while (rest.length > 0) {
    const worth = ({ app, score }: Candidate) =>
      (score * (app.id === place?.app ? 1.5 : 1)) / 2 ** picked.filter((other) => other.app === app).length;
    const next = rest.reduce((a, b) => (worth(b) > worth(a) ? b : a));
    picked.push(next);
    rest = rest.filter((other) => other !== next);
  }
  return picked;
}

// ---------------------------------------------------------------------------
// Matching words
// ---------------------------------------------------------------------------

/** "Next.js" and "NextJS" are the same, and so are "caching" and "cached". */
function readTerms(text: string): string[] {
  const words = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/['’]\p{L}{1,2}\b/gu, '')
    .replace(/(?<=\p{L})\.(?=\p{L})/gu, '')
    .match(/[\p{L}\p{N}]+/gu);
  return (words ?? []).filter((word) => word.length > 1 && !IGNORED.has(word)).map(stem);
}

function stem(word: string): string {
  if (word.length < 5) return word.length === 4 && /[^s]s$/.test(word) ? word.slice(0, -1) : word;
  return word
    .replace(/(ies|ied)$/, 'y')
    .replace(/(?<=\p{L}{3})(ing|ed|es|s)$/u, '')
    .replace(/(?<=\p{L}{4}[^e])er$/u, '')
    .replace(/([^aeiouls])\1$/, '$1')
    .replace(/(?<=\p{L}{3})e$/u, '');
}

function scoreSections(content: PortfolioContent, terms: Set<string>): Candidate[] {
  const read = content.apps.flatMap((app) =>
    app.sections.map((section, index) => {
      const title = new Set([section.id, section.label, ...section.spots].flatMap(readTerms));
      // The first section also stands for the app's summary, which has no section of its own.
      const body = new Set(readTerms(index === 0 ? `${app.summary}\n${section.text}` : section.text));
      return { app, section, title, terms: new Set([...title, ...body]) };
    }),
  );
  const weights = [...terms].map((term) => {
    // A word that few sections have says more. Always above 1, see orderForApp().
    const found = read.filter((candidate) => candidate.terms.has(term)).length;
    return { term, weight: 1 + Math.log(1 + read.length / found) };
  });
  return read.map(({ app, section, title, terms: own }) => ({
    app,
    section,
    terms: own,
    score: sum(weights.map(({ term, weight }) => (own.has(term) ? weight * (title.has(term) ? 2 : 1) : 0))),
  }));
}

// ---------------------------------------------------------------------------
// Writing it down
// ---------------------------------------------------------------------------

function describeApps(content: PortfolioContent): string {
  const lines = content.apps.map(({ id, label, summary, sections }) => {
    const ids = sections.map((section) => section.id).join(', ');
    return `- ${id} (${label}): ${summary}${ids && ` Sections: ${ids}.`}`;
  });
  return `Every app on the portfolio:\n${lines.join('\n')}\n`;
}

type Shortening = {
  limit: number;
  terms: Set<string>;
  /** Leaves out the lines without a match even if there is room, unless none has one. */
  onlyMatches: boolean;
};

/** A section with its heading. One that is too long keeps its first line and the lines that fit `terms` best. */
function write(app: PortfolioApp, section: PortfolioSection, shortening?: Shortening): string {
  const spots = section.spots.length > 0 ? ` Spots: ${section.spots.join(', ')}.` : '';
  const heading = `\n[${app.id}/${section.id}] ${app.label}, ${section.label}.${spots}`;
  const whole = `${heading}\n${section.text}\n`;
  if (!shortening || whole.length <= shortening.limit) return whole;
  const { limit, terms, onlyMatches } = shortening;

  const opening = `${heading} Shortened.\n`;
  if (limit < Math.max(MIN_EXCERPT, opening.length)) return '';
  let headingIndex = -1;
  const lines = section.text.split('\n').map((text, index) => {
    if (text.endsWith(':')) headingIndex = index;
    const under = headingIndex >= 0 && headingIndex !== index ? headingIndex : null;
    return { text, index, under };
  });
  const matches = (text: string) => readTerms(text).filter((term) => terms.has(term)).length;
  const worth = ({ text, index, under }: (typeof lines)[number]) =>
    index === 0 ? 1000 : matches(text) + (under === null ? 0 : matches(lines[under].text));

  const best = [...lines].sort((a, b) => worth(b) - worth(a));
  const matching = best.filter((line) => worth(line) > 0);
  const kept = new Set<number>();
  let left = limit - opening.length;
  for (const line of onlyMatches && matching.length > 1 ? matching : best) {
    const needed = [line.index, ...(line.under === null ? [] : [line.under])].filter((index) => !kept.has(index));
    const size = sum(needed.map((index) => lines[index].text.length + 1));
    if (size > left) continue;
    needed.forEach((index) => kept.add(index));
    left -= size;
  }
  if (kept.size === 0) return '';
  const text = lines.filter(({ index }) => kept.has(index)).map((line) => line.text);
  return `${opening}${text.join('\n')}\n`;
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}
