import {
  asksForContact,
  asksToCompare,
  findNamedApps,
  normalize,
  type PortfolioChoice,
} from './portfolio-choice';
import { hasPlace, type PortfolioContent, type PortfolioPlace } from './portfolio-content';

// What the portfolio does beside an answer: at most one action and a few links. The actions are in
// docs/GUIDE_API.md. A clear request is read here, from its words. For any other question the model
// chooses a place, and it is checked here too. Nothing names an app, section, spot or address that
// isn't in the content file.

export type GuideView = 'desktop' | 'page';

export type GuideAction =
  | ({ type: 'open' } & PortfolioPlace)
  | { type: 'compare'; left: PortfolioPlace; right: PortfolioPlace }
  | { type: 'view'; view: GuideView; app?: string; section?: string }
  | { type: 'close'; app: string };

export type GuideLink = { label: string; url: string };

/** Saved with an answer, and given back with it. */
export type GuideExtras = { action: GuideAction | null; links: GuideLink[] };

export type GuideQuestion = {
  message: string;
  view: GuideView;
  /** False on screens too small for windows. */
  hasDesktop: boolean;
  /** What the visitor has in front of them. */
  place: PortfolioPlace | null;
};

/** The portfolio shows four at most. */
const MAX_LINKS = 3;

// ---------------------------------------------------------------------------
// Requests that need no model
// ---------------------------------------------------------------------------

/** A request that is nothing but a command, with what to say to it. */
export type GuideCommand = GuideExtras & { reply: string };

const POLITE =
  /\b(please|pls|thanks|thank you|now|can you|could you|would you|will you|can we|can i|could i|i want to|i want you to|i d like to|i would like to|let s|let me|let|just|ok|okay|hey|hi|instead|for me)\b/g;
const VIEW = '(?:(?:normal|plain|regular|simple|scrolling) )?(page|desktop)(?: (?:view|version|mode|layout))?';
const SWITCH_VIEW = new RegExp(
  `^(?:switch|change|go|get|take me|bring me|move|return|show me|show|see|view|use|open)(?: back| over)?(?: (?:it|this|everything)(?= (?:to|in|on|as|with) ))?(?: (?:to|in|on|as|with))?(?: (?:the|a))? ${VIEW}$`,
);
const ONLY_VIEW = /^(page|desktop) (?:view|version|mode)$/;
const IN_VIEW = new RegExp(` (?:on|in|as|to)(?: (?:the|a))? ${VIEW}$`);
const CLOSE = /^(?:close|shut|exit|quit)(?: down)?(?= |$)/;
const OPEN =
  /^(?:open(?: up)?|show(?: me)?|see|view|visit|launch|go(?: back)? to|take me(?: back)? to|bring me to|bring up|pull up|navigate to|jump to|switch(?: back)? to)(?= )/;
/** What a command may hold besides its verb and a place. Any other word makes it a question. */
const COMMAND_FILLER =
  /\b(the|a|an|your|my|aden|its|it|this|that|one|app|apps|window|windows|project|page|site|section|part|tab|of|in|on|from)\b/g;
const TOGETHER = /\b(and|with|next to|beside|side by side|together|each other|both|vs|versus)\b/;

export function readCommand(
  content: PortfolioContent,
  { message, view, hasDesktop, place }: GuideQuestion,
  /** From portfolio-choice.ts: what "it" stands for. */
  about: string[],
): GuideCommand | null {
  const words = tidy(normalize(message).replace(POLITE, ' '));
  const isDesktop = hasDesktop && view === 'desktop';

  const wanted = SWITCH_VIEW.exec(words) ?? ONLY_VIEW.exec(words);
  if (wanted) return switchView(wanted[1] as GuideView, null);

  if (CLOSE.test(words)) {
    const rest = words.replace(CLOSE, '');
    const named = findNamedApps(content, message);
    const isAll = /^ (all|everything)( (the |of )*(windows|apps|them))?$/.test(rest);
    const others = named.reduce((left, id) => withoutApp(content, left, id), rest);
    if (!isAll && !isOnlyFiller(named.length > 1 ? others.replace(/\band\b/g, ' ') : others)) return null;
    if (isDesktop && (isAll || named.length > 1)) {
      return say('I can only close one window at a time. Tell me which one.');
    }
    const app = named[0] ?? place?.app ?? about[0];
    if (!isDesktop || !app || app === 'home') return nothingToClose;
    return say(`Closing ${labelOf(content, app)}.`, { type: 'close', app });
  }

  if (!OPEN.test(words)) return null;
  const inView = IN_VIEW.exec(words);
  const request = words.replace(OPEN, '').replace(IN_VIEW, '');
  const target = readTarget(content, request, findNamedApps(content, message), about.length > 0 || !place ? about : [place.app]);
  if (!target) return null;
  if (inView && target.type === 'open') return switchView(inView[1] as GuideView, target);
  return openPlace(target);

  function switchView(next: GuideView, to: ({ type: 'open' } & PortfolioPlace) | null): GuideCommand {
    if (next === 'desktop' && !hasDesktop) {
      const reply = 'The desktop needs a wider screen than this one, so I can only show the page here.';
      return to ? { ...openPlace(to), reply } : say(reply);
    }
    if (next === view) return to ? openPlace(to) : say(`This is already the ${next}.`);
    const { app, section } = to ?? {};
    return say(`Switching to the ${next}${app ? `, at ${labelOf(content, app)}` : ''}.`, {
      type: 'view',
      view: next,
      ...(app && { app }),
      ...(section && { section }),
    });
  }

  function openPlace(action: Extract<GuideAction, { type: 'open' | 'compare' }>): GuideCommand {
    if (action.type === 'compare') {
      const [left, right] = [action.left, action.right].map(({ app }) => labelOf(content, app));
      return say(`Here you go: ${left} and ${right}.`, action);
    }
    const app = content.apps.find(({ id }) => id === action.app);
    const section = app?.sections.find(({ id }) => id === action.section);
    return {
      reply: section ? `Here you go: ${app?.label}, ${section.label}.` : `Here you go: ${app?.label}. ${app?.summary}`,
      action,
      links: linksOf(content, action.app),
    };
  }
}

const nothingToClose = say("There's no window to close here.");

function say(reply: string, action: GuideAction | null = null): GuideCommand {
  return { reply, action, links: [] };
}

/** The place a command names, when it names nothing else. */
function readTarget(
  content: PortfolioContent,
  request: string,
  named: string[],
  /** What it is about when it names nothing: "open it", "show me the links". */
  about: string[],
): Extract<GuideAction, { type: 'open' | 'compare' }> | null {
  // "The projects section of your resume" names two apps, and one of them is a section of the other.
  const hosts = named.length > 0 ? named : about.length === 1 ? about : [];
  for (const id of hosts.length <= 2 ? hosts : []) {
    if (hosts.length === 2 && TOGETHER.test(request)) break;
    const rest = withoutApp(content, request, id);
    const sections = content.apps.find((app) => app.id === id)?.sections ?? [];
    const names = sections
      .flatMap((section) => [section.label, section.id].map((name) => ({ section, name: tidy(normalize(name)) })))
      .sort((a, b) => b.name.length - a.name.length);
    const match = names.find(({ name }) => ` ${rest} `.includes(` ${name} `));
    if (match && isOnlyFiller(` ${rest} `.replace(` ${match.name} `, ' '))) {
      return { type: 'open', app: id, section: match.section.id };
    }
    if (hosts.length === 1 && isOnlyFiller(rest)) return { type: 'open', app: id };
  }
  if (named.length !== 2) return null;
  const rest = named.reduce((words, id) => withoutApp(content, words, id), request);
  return isOnlyFiller(rest.replace(new RegExp(TOGETHER, 'g'), ' '))
    ? { type: 'compare', left: { app: named[0] }, right: { app: named[1] } }
    : null;
}

function withoutApp(content: PortfolioContent, words: string, id: string): string {
  const app = content.apps.find((other) => other.id === id);
  return [app?.label ?? '', ...(app?.names ?? [])]
    .map((name) => tidy(normalize(name)))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .reduce((rest, name) => ` ${rest} `.split(` ${name} `).join(' '), words);
}

function isOnlyFiller(words: string): boolean {
  return words.replace(COMMAND_FILLER, ' ').trim() === '';
}

function tidy(words: string): string {
  return words.trim().replace(/\s+/g, ' ');
}

// ---------------------------------------------------------------------------
// The action for a question that the model answers
// ---------------------------------------------------------------------------

const ASKS_TO_STAY = /\b(don t|do not|dont|without|no need to|stop) (open|clos|mov|show|switch|chang)/;

/** For a question that says what to show: two apps to compare, or how to reach the author. */
export function decideAction(
  content: PortfolioContent,
  message: string,
  choice: PortfolioChoice,
): GuideAction | null {
  if (ASKS_TO_STAY.test(normalize(message))) return null;
  const [left, right, third] = choice.about;
  if (right && !third && asksToCompare(message)) {
    return { type: 'compare', left: bestPlace(choice, left), right: bestPlace(choice, right) };
  }
  const contact = { app: 'contact', section: 'paths' };
  const isAboutReaching = choice.about.every((app) => app === 'contact') && !/^ (why|how did|what did) /.test(normalize(message));
  return isAboutReaching && asksForContact(message) && hasPlace(content, contact)
    ? { type: 'open', ...contact }
    : null;
}

/**
 * What the model chose, if it can be used. Without a choice, or with one that names something unknown,
 * the section that fits best when the question is about one app.
 */
export function chooseAction(
  content: PortfolioContent,
  { message, place }: Pick<GuideQuestion, 'message' | 'place'>,
  choice: PortfolioChoice,
  block: Record<string, unknown> | null,
): GuideAction | null {
  if (ASKS_TO_STAY.test(normalize(message)) || block?.covered === false) return null;

  if (Array.isArray(block?.compare) && block.compare.length === 2) {
    const [left, right] = block.compare.map((written) => readPlace(content, written));
    if (left && right && left.app !== right.app) return { type: 'compare', left, right };
  }
  let target = readPlace(content, block?.open);
  if (!target && (!block || block.open || block.compare) && choice.about.length === 1) {
    target = bestPlace(choice, choice.about[0]);
  }
  if (!target || target.app === 'home') return null;
  const isInFront =
    target.app === place?.app && !target.spot && (!target.section || target.section === place.section);
  return isInFront ? null : { type: 'open', ...target };
}

/** "bfr/scaling" or "bfr/scaling/chart", as headings are written in the prompt. An unknown spot is left out. */
function readPlace(content: PortfolioContent, written: unknown): PortfolioPlace | null {
  if (typeof written !== 'string') return null;
  const [app, section, spot] = written.trim().replace(/^\[|\]$/g, '').split('/');
  const place = { app, ...(section && { section }) };
  if (!hasPlace(content, place)) return null;
  return spot && hasPlace(content, { ...place, spot }) ? { ...place, spot } : place;
}

/** The sections in a choice are in the order of how well they fit. */
function bestPlace({ sections }: PortfolioChoice, app: string): PortfolioPlace {
  return sections.find((section) => section.app === app) ?? { app };
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

const BLOG = 'https://glassatlas.dev';
const NOTE_LINK = 'note/';
/** The words the prompt asks for. Someone who gets them is shown how to ask the author. */
const NOT_ON_HERE = /(?:n['’]t|\bnot) on here\b/i;

export type OfferedNote = { slug: string; title: string };

/** What the model may offer, by id. It never sees an address. */
export function listLinks(content: PortfolioContent, notes: readonly OfferedNote[]): string {
  const links = content.links.map(({ id, label }) => `- ${id}: ${oneLine(label)}`);
  const titles = notes.map(({ slug, title }) => `- ${NOTE_LINK}${slug}: my blog note "${oneLine(title)}"`);
  return [...links, ...titles].join('\n');
}

/**
 * For the answer's text, in pieces as it arrives: a link's id that the model wrote there becomes its
 * address, and a note's its title. "email" and "github" are ordinary words, so only ids with a "-" or "/" count.
 */
export function createIdCheck(
  content: PortfolioContent,
  notes: readonly OfferedNote[],
): (piece: string, isEnd?: boolean) => string {
  const shown = new Map([
    ...content.links.map(({ id, url }) => [id, url.replace(/^(https:\/\/|mailto:)/, '').replace(/\/$|\?.*$/, '')] as const),
    ...notes.map(({ slug, title }) => [`${NOTE_LINK}${slug}`, `"${oneLine(title)}"`] as const),
  ].filter(([id]) => /[-/]/.test(id)));
  let held = '';

  return (piece, isEnd = false) => {
    const text = held + piece;
    // The last word may go on in the next piece.
    const end = isEnd ? text.length : text.search(/[\w./-]*$/);
    held = text.slice(end);
    return text
      .slice(0, end)
      .replace(/[\w./-]*\w/g, (word) => shown.get(word) ?? word);
  };
}

export function chooseLinks(
  content: PortfolioContent,
  notes: readonly OfferedNote[],
  {
    action,
    block,
    answer,
  }: { action: GuideAction | null; block: Record<string, unknown> | null; answer: string },
): GuideLink[] {
  const contact = linksOf(content, 'contact');
  if (action?.type === 'open' && action.app === 'contact') return contact;

  const ids: unknown[] = Array.isArray(block?.links) ? block.links : [];
  const chosen = ids.flatMap((id) => {
    const link = content.links.find((other) => other.id === id);
    if (link) return toLink(link);
    const note = notes.find(({ slug }) => id === `${NOTE_LINK}${slug}`);
    return note ? { label: oneLine(note.title), url: `${BLOG}/notes/${note.slug}` } : [];
  });
  const isMissing = block?.covered === false || NOT_ON_HERE.test(answer);
  const all = isMissing ? [...contact.slice(0, 1), ...chosen] : chosen;
  return all.filter(({ url }, index) => all.findIndex((other) => other.url === url) === index).slice(0, MAX_LINKS);
}

export function linksOf(content: PortfolioContent, app: string): GuideLink[] {
  return content.links.filter((link) => link.app === app).slice(0, MAX_LINKS).map(toLink);
}

function toLink({ label, url }: GuideLink): GuideLink {
  return { label, url };
}

function labelOf(content: PortfolioContent, id: string): string {
  return content.apps.find((app) => app.id === id)?.label ?? id;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
