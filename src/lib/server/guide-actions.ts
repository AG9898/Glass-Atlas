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

/** The only actions that a model can choose. */
type PlaceAction =
  | ({ type: 'open' } & PortfolioPlace)
  | { type: 'compare'; left: PortfolioPlace; right: PortfolioPlace };

/** Apps, never single windows: Waypoint's reading and its phone go together. */
type SomeOrAll = { apps: string[] } | { all: true };

export type GuideAction =
  | PlaceAction
  | { type: 'view'; view: GuideView; app?: string; section?: string }
  | { type: 'close'; app: string }
  | ({ type: 'close' | 'minimize' } & SomeOrAll)
  | { type: 'maximize'; app: string }
  | { type: 'arrange'; layout: 'tidy' }
  | { type: 'theme'; theme: 'light' | 'dark' };

/**
 * These go out without words. Only the portfolio knows which windows are open, so it says what
 * happened, and it refuses one that comes with text. Closing one app is older and has its words.
 */
export function comesAlone(action: GuideAction): boolean {
  switch (action.type) {
    case 'close':
      return !('app' in action);
    case 'minimize':
    case 'maximize':
    case 'arrange':
    case 'theme':
      return true;
    default:
      return false;
  }
}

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

/** A request that is nothing but a command, with what to say to it. For an action that comes alone, that is only saved. */
export type GuideCommand = GuideExtras & { reply: string };

const POLITE =
  /\b(please|pls|plz|thanks|thank you|now|(can|could|would|will) (you|u)|can we|can i|could i|(i want|i need|i d like|id like|i would like)( you)? to|let s|lets|let me|let|just|also|actually|ok|okay|hey|hi|instead|for me)\b/g;
const VIEW = '(?:(?:normal|plain|regular|simple|scrolling) )?(page|desktop)(?: (?:view|version|mode|layout))?';
const SWITCH_VIEW = new RegExp(
  `^(?:switch|change|go|get|take me|bring me|move|return|show me|show|see|view|use|open)(?: back| over)?(?: (?:it|this|everything)(?= (?:to|in|on|as|with) ))?(?: (?:to|in|on|as|with))?(?: (?:the|a))? ${VIEW}$`,
);
const ONLY_VIEW = /^(page|desktop) (?:view|version|mode)$/;
const IN_VIEW = new RegExp(` (?:on|in|as|to)(?: (?:the|a))? ${VIEW}$`);
/** On the desktop this means the desktop behind the windows. */
const SHOW_DESKTOP = /^(?:show(?: me)?|see)(?: the)? desktop$/;
const OPEN =
  /^(?:open(?: up)?|show(?: me)?|see|view|visit|launch|go(?: back)? to|take me(?: back)? to|bring me to|bring up|pull up|navigate to|jump to|switch(?: back)? to)(?= )/;
/** What a command may hold besides its verb and a place. Any other word makes it a question. */
const COMMAND_FILLER =
  /\b(the|a|an|your|my|aden|its|it|this|that|one|app|apps|window|windows|project|page|site|section|part|tab|of|in|on|from)\b/g;
/** What can be done to windows. `what` holds the words for which ones. */
const WINDOW_REQUESTS: [type: 'close' | 'minimize' | 'maximize', words: RegExp][] = [
  ['close', /^(?:close|shut|exit|quit)(?: down)?(?<what>| .+?)(?: down)?$/],
  ['minimize', /^(?:minimi[sz]e|hide)(?<what>| .+?)(?: (?:in|into|to) the dock)?$/],
  ['minimize', /^(?:put|send|move)(?<what> .+) (?:in|into|to) the dock$/],
  ['maximize', /^(?:maximi[sz]e|enlarge)(?<what>| .+)$/],
  ['maximize', /^(?:make|put)(?<what> .+?)(?: a (?:bit|little))? (?:bigger|larger|(?:in |into )?full ?screen)$/],
  ['maximize', /^(?:go |enter )?full ?screen(?: mode)?(?<what>| .+)$/],
];
const EVERY_WINDOW =
  /^(?:everything|them all|(?:all|every)(?: (?:of|the|my|your|these|open|single|them|windows?|apps?))*|(?:(?:the|my|your|these|open) )*(?:windows|apps))$/;
const WINDOW_FILLER = /\b(the|your|my|aden|its|it|this|that|one|apps?|windows?)\b/g;

/** Except for "tidy", these words need the windows named: "sort your projects" is a question. */
const TIDY =
  /^(?:tidy|(?:clean|line|sort|organi[sz]e|(?:re)?arrange)(?=.* (?:windows|desktop|screen|everything)\b))(?= |$)/;
const TIDY_FILLER = /\b(up|out|all|open|the|these|your|my|it|this|things|everything|windows|apps|desktop|screen)\b/g;

const LIGHTS_FILLER = /\b(turn|switch|put|the|back|lights?)\b/g;
const THEME = /\b(?:(?:dark|light)(?:er)?|(?:night|day)(?= (?:mode|theme)))\b/;
/** "Dark" alone says too little. */
const ASKS_FOR_THEME = /^(?:turn|switch|change|go|set|put|make|get|use|try|give me|enable|activate) |\b(?:mode|theme)\b/;
const TURNS_OFF = /\b(?:off|disable|exit)\b/;
const THEME_FILLER =
  /\b(turn|switch|change|go|set|put|make|get|use|try|give me|i want|enable|activate|on|off|disable|exit|back|over|again|to|in|into|mode|theme|the|a|your|it|this|everything|site|website|page|portfolio|desktop)\b/g;

/** Where a project itself runs inside its window. */
const LIVE_PLACES: readonly PortfolioPlace[] = [
  { app: 'glass-atlas', section: 'overview' },
  { app: 'waypoint', section: 'overview', spot: 'phone' },
];
const LIVE = /\b(?:live|real|actual)\b/;
const LIVE_FILLER = /\b(live|real|actual|version|website|thing)\b/g;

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
  if (wanted && isDesktop && SHOW_DESKTOP.test(words)) return alone({ type: 'minimize', all: true });
  if (wanted) return switchView(wanted[1] as GuideView, null);

  const theme = readTheme(words);
  if (theme) return alone({ type: 'theme', theme });

  if (TIDY.test(words) && isOnlyFiller(words.replace(TIDY, ''), TIDY_FILLER)) {
    return isDesktop ? alone({ type: 'arrange', layout: 'tidy' }) : noWindowsTo('tidy up');
  }

  for (const [type, pattern] of WINDOW_REQUESTS) {
    const what = pattern.exec(words)?.groups?.what;
    const windows = what !== undefined && readWindows(type, what.trim());
    if (windows) return changeWindows(type, windows);
  }

  if (!OPEN.test(words)) return null;
  const inView = IN_VIEW.exec(words);
  const request = words.replace(OPEN, '').replace(IN_VIEW, '');
  const named = findNamedApps(content, message);
  const unnamed = about.length > 0 || !place ? about : [place.app];
  if (LIVE.test(request) && !inView) {
    const app = readTarget(content, request.replace(LIVE_FILLER, ' '), named, unnamed);
    const live = LIVE_PLACES.find((other) => app?.type === 'open' && !app.section && other.app === app.app);
    if (live && hasPlace(content, live)) {
      return { ...openPlace({ type: 'open', ...live }), reply: `Here is the live ${labelOf(content, live.app)}.` };
    }
  }
  const target = readTarget(content, request, named, unnamed);
  if (!target) return null;
  if (inView && target.type === 'open') return switchView(inView[1] as GuideView, target);
  return openPlace(target);

  /** Which windows a request is about: none when nothing is in front, and null when it has other words too. */
  function readWindows(type: 'close' | 'minimize' | 'maximize', what: string): SomeOrAll | null {
    if (EVERY_WINDOW.test(what)) return { all: true };
    // After "Compare BFR and Cloo".
    if (/^(?:them|both|them both|both of them|both windows)$/.test(what)) return about.length === 2 ? { apps: about } : null;
    const named = findNamedApps(content, message);
    const others = named.reduce((left, id) => withoutApp(content, left, id), what);
    const rest = named.length > 1 ? others.replace(/\b(and|both)\b/g, ' ') : others;
    if (!isOnlyFiller(rest, type === 'close' ? COMMAND_FILLER : WINDOW_FILLER)) return null;
    const front = place?.app ?? about[0];
    return { apps: named.length > 0 || !front ? named : [front] };
  }

  function changeWindows(type: 'close' | 'minimize' | 'maximize', windows: SomeOrAll): GuideCommand {
    const [app, second] = 'apps' in windows ? windows.apps : [];
    const isOne = 'apps' in windows && !second;
    if (type === 'close' && isOne) {
      if (!isDesktop || !app || app === 'home') return say("There's no window to close here.");
      return say(`Closing ${labelOf(content, app)}.`, { type, app });
    }
    if (!isDesktop) return noWindowsTo(type);
    if (isOne && !app) return say(`There's no window in front to ${type}.`);
    if (type !== 'maximize') return alone({ type, ...windows });
    return isOne ? alone({ type, app }) : say('Only one window can fill the screen. Tell me which one.');
  }

  function alone(action: GuideAction): GuideCommand {
    return say(`The site was asked to ${describeRequest(content, action)}.`, action);
  }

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

  function openPlace(action: PlaceAction): GuideCommand {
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

function noWindowsTo(verb: string): GuideCommand {
  return say(`There are no windows to ${verb} on the page.`);
}

function say(reply: string, action: GuideAction | null = null): GuideCommand {
  return { reply, action, links: [] };
}

/** For the saved conversation. Nobody here knows whether it was possible, so it only says what was asked. */
function describeRequest(content: PortfolioContent, action: GuideAction): string {
  switch (action.type) {
    case 'arrange':
      return 'tidy up the windows';
    case 'theme':
      return `switch to ${action.theme} mode`;
    case 'maximize':
      return `maximize ${labelOf(content, action.app)}`;
    default: {
      const apps = 'apps' in action ? action.apps.map((app) => labelOf(content, app)) : ['every window'];
      return `${action.type} ${apps.join(' and ')}`;
    }
  }
}

function readTheme(words: string): 'light' | 'dark' | null {
  const switched = tidy(words.replace(LIGHTS_FILLER, ' '));
  if (/\blights?\b/.test(words) && /^(on|off|out)$/.test(switched)) return switched === 'on' ? 'light' : 'dark';

  const [named] = THEME.exec(words) ?? [];
  if (!named || !ASKS_FOR_THEME.test(words) || !isOnlyFiller(words.replace(THEME, ' '), THEME_FILLER)) return null;
  const isDark = /^(dark|night)/.test(named);
  return isDark === TURNS_OFF.test(words) ? 'light' : 'dark';
}

/** The place a command names, when it names nothing else. */
function readTarget(
  content: PortfolioContent,
  request: string,
  named: string[],
  /** What it is about when it names nothing: "open it", "show me the links". */
  about: string[],
): PlaceAction | null {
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

function isOnlyFiller(words: string, filler = COMMAND_FILLER): boolean {
  return words.replace(filler, ' ').trim() === '';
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
): PlaceAction | null {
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
): PlaceAction | null {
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
