/**
 * The shared styles hold nothing that is unused, and nothing uses a token that doesn't exist. An unknown
 * custom property fails without an error: the declaration is dropped.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '..');
const texts = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(svelte|css|ts|html)$/.test(entry.name) && !entry.name.endsWith('.test.ts'))
  .map((entry) => ({
    name: entry.name,
    text: readFileSync(join(entry.parentPath, entry.name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''),
  }));
const css = texts.find(({ name }) => name === 'app.css')!.text;
const others = texts.filter(({ name }) => name !== 'app.css').map(({ text }) => text).join('\n');
const everything = `${css}\n${others}`;

const unique = (matches: Iterable<RegExpMatchArray>) => [...new Set([...matches].map(([, name]) => name))];

describe('shared styles', () => {
  it('have no token that nothing uses', () => {
    const tokens = unique(css.matchAll(/^ {2}(--[\w-]+):/gm));
    expect(tokens.length).toBeGreaterThan(30);
    // note-panes.ts puts the topic's name together
    const used = (token: string) =>
      new RegExp(`var\\(${token}[),]`).test(everything) || (/^--topic-/.test(token) && others.includes('var(--topic-${'));
    expect(tokens.filter((token) => !used(token))).toEqual([]);
  });

  it('have no class that nothing uses', () => {
    const classes = unique(css.matchAll(/\.(ga-[\w-]+)/g));
    expect(classes.length).toBeGreaterThan(20);
    expect(classes.filter((name) => !new RegExp(`${name}(?![\\w-])`).test(others))).toEqual([]);
  });

  it('are never asked for a token that nothing sets', () => {
    // Bits UI sets its own, and PaneMap.svelte puts the names of its boxes together
    const used = unique(everything.matchAll(/var\((--(?!bits-|narrow-|wide-)[\w-]+)\)/g));
    const isSet = (token: string) => new RegExp(`(?<!var\\()${token}(?:['"]?\\]?\\s*:|=)`).test(everything);
    expect(used.filter((token) => !isSet(token))).toEqual([]);
  });
});
