/**
 * Server-side Mermaid diagram renderer.
 *
 * Mermaid is fundamentally a browser-oriented library — it lays out diagrams
 * by measuring text and shapes through real DOM/SVG APIs (`document`,
 * `SVGElement.getBBox`, etc.) and there is no dependency-injection seam for a
 * custom document. To render a diagram to SVG on the server we run mermaid
 * against a jsdom document and add the SVG measuring methods jsdom does not
 * implement (`svg-box.ts`). Text widths are estimates, so the layout is
 * close, not pixel-perfect — an accepted tradeoff to avoid a headless
 * browser dependency (Playwright/Puppeteer) for occasional note diagrams.
 *
 * `renderMermaidToSvg` never throws. Invalid Mermaid syntax, or any other
 * renderer failure, resolves `{ ok: false, error }` so callers (see
 * `markdown.ts`) can fall back to a readable source block instead of
 * crashing note page rendering.
 *
 * Because rendering depends on ambient globals (`window`, `document`, ...)
 * that only exist in a real browser, this module installs them onto
 * `globalThis` immediately before each render and restores the previous
 * values immediately after (see `installGlobals`/`restoreGlobals`). Renders
 * are also serialized through a single in-process mutex so concurrent
 * renders never clobber each other's installed globals. This module must
 * never leave browser globals installed outside of an in-flight render —
 * doing so would make unrelated server code (e.g. any library that branches
 * on `typeof window`) incorrectly think it is running in a browser for the
 * rest of the process lifetime.
 *
 * This module is server-only — never import from client components.
 */

import { JSDOM } from 'jsdom';
import type { MermaidConfig } from 'mermaid';
import { svgBox, textWidth, type Box } from './svg-box';

export type MermaidRenderResult = { ok: true; svg: string } | { ok: false; error: string };

type GlobalPatchKey =
  | 'window'
  | 'document'
  | 'navigator'
  | 'DOMParser'
  | 'SVGElement'
  | 'HTMLElement'
  | 'Element'
  | 'CSSStyleSheet'
  | 'getComputedStyle';

type GlobalSnapshot = Partial<Record<GlobalPatchKey, unknown>>;

const GLOBAL_PATCH_KEYS: GlobalPatchKey[] = [
  'window',
  'document',
  'navigator',
  'DOMParser',
  'SVGElement',
  'HTMLElement',
  'Element',
  'CSSStyleSheet',
  'getComputedStyle',
];

type MutableGlobal = Record<string, unknown>;

function globalRecord(): MutableGlobal {
  return globalThis as unknown as MutableGlobal;
}

let jsdomWindow: JSDOM['window'] | null = null;

/**
 * Lazily builds a single reusable jsdom window with the SVG layout method
 * stand-ins mermaid's D3-based layout needs (jsdom implements neither
 * `getBBox`, `getComputedTextLength`, nor `getScreenCTM`).
 */
function getJsdomWindow(): JSDOM['window'] {
  if (jsdomWindow) return jsdomWindow;

  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    pretendToBeVisual: true,
  });
  const svgProto = dom.window.SVGElement.prototype as unknown as {
    getBBox?: (this: Element) => Box;
    getBoundingClientRect: (this: Element) => Box;
    getComputedTextLength?: (this: Element) => number;
    getScreenCTM?: () => unknown;
  };
  svgProto.getBBox = function () {
    return svgBox(this);
  };
  svgProto.getBoundingClientRect = svgProto.getBBox; // Mermaid only reads sizes from it
  svgProto.getComputedTextLength = function () {
    return textWidth(this);
  };
  svgProto.getScreenCTM = () => ({ inverse: () => ({}) });

  jsdomWindow = dom.window;
  return jsdomWindow;
}

/** Installs jsdom globals for the duration of a render; returns the prior values to restore. */
function installGlobals(window: JSDOM['window']): GlobalSnapshot {
  const target = globalRecord();
  const previous: GlobalSnapshot = {};
  for (const key of GLOBAL_PATCH_KEYS) {
    previous[key] = target[key];
  }

  target.window = window;
  target.document = window.document;
  target.DOMParser = window.DOMParser;
  target.SVGElement = window.SVGElement;
  target.HTMLElement = window.HTMLElement;
  target.Element = window.Element;
  target.CSSStyleSheet = window.CSSStyleSheet;
  target.getComputedStyle = window.getComputedStyle.bind(window);
  // `navigator` is a getter-only global in some Node versions; define it explicitly.
  Object.defineProperty(target, 'navigator', { value: window.navigator, configurable: true });

  return previous;
}

/** Restores globals captured by `installGlobals`, deleting any that were previously unset. */
function restoreGlobals(previous: GlobalSnapshot): void {
  const target = globalRecord();
  for (const key of GLOBAL_PATCH_KEYS) {
    const value = previous[key];
    if (value === undefined) {
      delete target[key];
    } else if (key === 'navigator') {
      Object.defineProperty(target, 'navigator', { value, configurable: true });
    } else {
      target[key] = value;
    }
  }
}

type MermaidModule = typeof import('mermaid')['default'];

let mermaidModulePromise: Promise<MermaidModule> | null = null;

/** Imports the `mermaid` package once and caches it. Importing it does not require DOM globals. */
function getMermaidModule(): Promise<MermaidModule> {
  if (!mermaidModulePromise) {
    mermaidModulePromise = import('mermaid').then((module) => module.default);
  }
  return mermaidModulePromise;
}

// Light enough for the labels, which are black, and different enough from each other
const PIE_GREYS = ['#ffffff', '#cccccc', '#999999', '#e5e5e5', '#b3b3b3'];

const pieColours = Object.fromEntries(
  Array.from({ length: 12 }, (_, i) => [`pie${i + 1}`, PIE_GREYS[i % PIE_GREYS.length]]),
);

const MERMAID_CONFIG: MermaidConfig = {
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false, // HTML labels have no size without a real browser
  theme: 'neutral', // plain greys, given dark versions by followTheme()
  themeVariables: { mainBkg: '#ffffff', fontFamily: 'var(--site)', pieOpacity: '1', ...pieColours },
  gantt: { useWidth: 800 },
};

const COLOUR = /((?:fill|stroke|(?:background-|stop-|flood-)?color)(?::\s*|="))(#[\da-f]{3,8}\b|(?:rgb|hsl)a?\([^()]*\)|[a-z]+\b(?![(-]))/gi;
const NOT_COLOURS = new Set(['none', 'transparent', 'inherit', 'initial', 'revert', 'currentcolor']);

/** Gives every colour in the diagram, the author's own included, a dark version: light becomes dark. */
function followTheme(svg: string): string {
  const inTags = /<style[^>]*>[^<]*<\/style>|<[^>]+>/g; // never the words in a label
  return svg.replace(inTags, (tag) =>
    tag.replace(COLOUR, (written: string, property: string, colour: string) =>
      NOT_COLOURS.has(colour.toLowerCase())
        ? written
        : `${property}light-dark(${colour}, hsl(from ${colour} h s calc(100 - l * 0.93)))`,
    ),
  );
}

const SMALLEST_SCALE = 0.75; // below this, a wide diagram scrolls instead of shrinking further

function keepReadable(svg: string): string {
  return svg.replace(
    /max-width: ([\d.]+)px;/,
    (written, width) => `${written} min-width: ${Math.round(Number(width) * SMALLEST_SCALE)}px;`,
  );
}

// Serializes renders so only one render has jsdom globals installed at a time.
let mutex: Promise<void> = Promise.resolve();
let renderCounter = 0;

async function renderOnce(source: string): Promise<string> {
  const window = getJsdomWindow();
  const previous = installGlobals(window);
  try {
    const mermaid = await getMermaidModule();
    mermaid.initialize(MERMAID_CONFIG);
    renderCounter += 1;
    const { svg } = await mermaid.render(`mermaid-diagram-${renderCounter}`, source);
    return keepReadable(followTheme(svg));
  } finally {
    restoreGlobals(previous);
  }
}

/**
 * Renders Mermaid diagram source to an SVG string. Never throws — resolves
 * `{ ok: false, error }` for invalid syntax, empty input, or any renderer
 * failure so callers can fall back to a readable source block.
 */
export async function renderMermaidToSvg(source: string): Promise<MermaidRenderResult> {
  const trimmed = source.trim();
  if (!trimmed) {
    return { ok: false, error: 'Mermaid diagram source is empty.' };
  }

  const run = mutex.then(() => renderOnce(trimmed));
  // Keep the mutex chain alive regardless of outcome, but never let a
  // rejection propagate into the shared chain — that would permanently
  // poison every subsequent render.
  mutex = run.then(
    () => undefined,
    () => undefined,
  );

  try {
    const svg = await run;
    return { ok: true, svg };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
