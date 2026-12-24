import { env } from '$env/dynamic/private';
import { describeError } from './db/describe-error';

// The content file of adenguo.com: what is read, how often, and what is kept of it.
// The contract is docs/GUIDE_API.md. Which parts a question needs is portfolio-choice.ts.

const DEFAULT_URL = 'https://adenguo.com/guide-content.json';
const VERSION = 1;

const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
const TIME_LIMIT_MS = 5000;

/** The portfolio's build fails over the same numbers. */
const MAX_BYTES = 100_000;
const MAX_TEXT = 8000;
const MAX_SUMMARY = 400;
const MAX_LABEL = 60;

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PATH = /^(\/|(\/[a-z0-9-]+)+)$/;

/** A section's id is only unique within its app. */
export type PortfolioPlace = { app: string; section?: string; spot?: string };

export type PortfolioSectionRef = { app: string; section: string };

export type PortfolioSection = {
  id: string;
  label: string;
  spots: string[];
  /** Plain lines. One that ends in a colon is a heading. */
  text: string;
  /** Sections whose text is on this one's screen too. */
  alsoShows: PortfolioSectionRef[];
};

export type PortfolioApp = {
  id: string;
  label: string;
  /** Its address on the portfolio, "/bfr". */
  path: string;
  /** Lowercase names a visitor might type. */
  names: string[];
  summary: string;
  sections: PortfolioSection[];
};

export type PortfolioLink = { id: string; label: string; url: string } & PortfolioPlace;

/** Everything a reply may name. Whatever isn't in here doesn't exist. */
export type PortfolioContent = {
  /** The portfolio's origin, without a slash at the end. */
  site: string;
  apps: PortfolioApp[];
  links: PortfolioLink[];
};

export function hasPlace(content: Pick<PortfolioContent, 'apps'>, place: PortfolioPlace): boolean {
  const app = content.apps.find(({ id }) => id === place.app);
  if (!app) return false;
  if (place.section === undefined) return place.spot === undefined;
  const section = app.sections.find(({ id }) => id === place.section);
  return !!section && (place.spot === undefined || section.spots.includes(place.spot));
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

let lastGood: PortfolioContent | null = null;
let nextReadAt = 0;
let reading: Promise<void> | null = null;

/**
 * The content, read again when the last good copy is a day old. When that
 * fails, the old copy stays. Null means there has never been a good one.
 */
export async function getPortfolioContent(): Promise<PortfolioContent | null> {
  if (Date.now() >= nextReadAt) {
    reading ??= readAgain().finally(() => (reading = null));
    await reading;
  }
  return lastGood;
}

/**
 * The same, for someone who can do without: after `waitMs` it is the copy in memory, or null. The read
 * goes on, for the next question.
 */
export async function getPortfolioContentWithin(waitMs: number): Promise<PortfolioContent | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, waitMs);
  });
  await Promise.race([getPortfolioContent(), waited]);
  clearTimeout(timer);
  return lastGood;
}

async function readAgain(): Promise<void> {
  try {
    const { content, dropped } = checkContent(await fetchJson());
    if (dropped.length > 0) {
      console.warn(`[portfolio] Left out of the content file: ${dropped.join(', ')}`);
    }
    lastGood = content;
    nextReadAt = Date.now() + DAY_MS;
  } catch (error) {
    console.error(`[portfolio] Couldn't read the content file: ${describeError(error)}`);
    nextReadAt = Date.now() + RETRY_MS;
  }
}

async function fetchJson(): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error(`no answer within ${TIME_LIMIT_MS / 1000} seconds`)),
    TIME_LIMIT_MS,
  );
  try {
    const response = await fetch(env.PORTFOLIO_CONTENT_URL || DEFAULT_URL, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok || !response.body) throw new Error(`status ${response.status}`);

    const decoder = new TextDecoder();
    let bytes = 0;
    let json = '';
    const reader = response.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      bytes += part.value.byteLength;
      if (bytes > MAX_BYTES) throw new Error(`larger than ${MAX_BYTES} bytes`);
      json += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(json + decoder.decode());
  } finally {
    clearTimeout(timer);
    // Ends the download when the file was refused halfway.
    controller.abort();
  }
}

// ---------------------------------------------------------------------------
// Checking
// ---------------------------------------------------------------------------

type Fields = Record<string, unknown>;

/**
 * Keeps the entries that fit the shape, and names the others by their position.
 * Throws when the file as a whole is no use. Fields it doesn't know are ignored.
 */
export function checkContent(value: unknown): { content: PortfolioContent; dropped: string[] } {
  if (!isFields(value)) throw new Error('not an object');
  const { version, site } = value;
  if (version !== VERSION) throw new Error(`version ${String(version)}, expected ${VERSION}`);
  if (!isOrigin(site)) throw new Error('no usable site address');

  const dropped: string[] = [];

  /** Reads a list, leaving out what `read` refuses. */
  function keep<T>(list: unknown, name: string, read: (item: unknown, name: string) => T | null): T[] {
    if (!Array.isArray(list)) {
      if (list !== undefined) dropped.push(name);
      return [];
    }
    return list.flatMap((item, index) => {
      const itemName = `${name}/${index}`;
      const result = read(item, itemName);
      if (result === null) dropped.push(itemName);
      return result === null ? [] : [result];
    });
  }

  /** The same, for entries with an id. Of two with the same one, the first counts. */
  function keepById<T extends { id: string }>(
    list: unknown,
    name: string,
    read: (fields: Fields & { id: string; label: string }, name: string) => T | null,
  ): T[] {
    const seen = new Set<string>();
    return keep(list, name, (item, itemName) => {
      if (!isFields(item)) return null;
      const { id, label } = item;
      if (!isId(id) || seen.has(id) || !isText(label, MAX_LABEL)) return null;
      const result = read({ ...item, id, label }, itemName);
      if (result) seen.add(id);
      return result;
    });
  }

  const apps = keepById(value.apps, 'apps', ({ id, label, path, names, summary, sections }, name) => {
    if (typeof path !== 'string' || !PATH.test(path) || !isText(summary, MAX_SUMMARY)) return null;
    return {
      id,
      label,
      path,
      names: keep(names, `${name}/names`, readName),
      summary,
      sections: keepById(sections, `${name}/sections`, (section, sectionName) => {
        if (!isText(section.text, MAX_TEXT)) return null;
        return {
          id: section.id,
          label: section.label,
          spots: keep(section.spots, `${sectionName}/spots`, (spot) => (isId(spot) ? spot : null)),
          text: section.text,
          alsoShows: keep(section.alsoShows, `${sectionName}/alsoShows`, readSectionRef),
        };
      }),
    };
  });
  if (apps.length === 0) throw new Error('no usable app');

  // References can only be checked once every app is known.
  for (const app of apps) {
    for (const section of app.sections) {
      section.alsoShows = section.alsoShows.filter((shown) => {
        const isKnown = hasPlace({ apps }, shown);
        if (!isKnown) dropped.push(`${app.id}/${section.id} also shows ${shown.app}/${shown.section}`);
        return isKnown;
      });
    }
  }

  const links = keepById(value.links, 'links', ({ id, label, url, app, section }) => {
    if (!isLinkUrl(url) || !isId(app) || !(section === undefined || isId(section))) return null;
    const place = section === undefined ? { app } : { app, section };
    return hasPlace({ apps }, place) ? { id, label, url, ...place } : null;
  });

  return { content: { site, apps, links }, dropped };
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_LABEL && ID.test(value);
}

function isText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= maxLength;
}

function isOrigin(value: unknown): value is string {
  return typeof value === 'string' && URL.canParse(value) && new URL(value).origin === value;
}

function isLinkUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !URL.canParse(value)) return false;
  return ['https:', 'mailto:'].includes(new URL(value).protocol);
}

function readName(value: unknown): string | null {
  return isText(value, MAX_LABEL) ? value.toLowerCase() : null;
}

function readSectionRef(value: unknown): PortfolioSectionRef | null {
  if (!isFields(value) || !isId(value.app) || !isId(value.section)) return null;
  return { app: value.app, section: value.section };
}
