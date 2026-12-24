/**
 * The rules of docs/MOTION.md that can be read from the source. How the moments look, and that they run
 * once, needs a browser (docs/TESTING.md, "Motion QA").
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../..');
const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(svelte|css)$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .map((path) => ({
    name: relative(SRC, path),
    text: readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''),
  }));

/** What a match's first group holds, in every file, as "file: match". */
function all(pattern: RegExp): string[] {
  return files.flatMap(({ name, text }) => [...text.matchAll(pattern)].map((match) => `${name}: ${match[1].trim()}`));
}

describe('motion', () => {
  it('is only in the places the motion guide names', () => {
    expect(new Set(all(/(@keyframes [\w-]+|\.animate\()/g))).toEqual(
      new Set([
        // The theme switch
        'app.css: @keyframes theme-wipe',
        // Used notes, and the component that comes with them
        'lib/components/NoteColumns.svelte: @keyframes slide',
        'lib/components/chat/UsedNotes.svelte: @keyframes slide',
        'lib/components/chat/AnswerComponent.svelte: @keyframes open',
        // A question that was just sent, and the panes that say an answer is on its way
        'lib/components/chat/Answer.svelte: @keyframes arrive',
        'lib/components/chat/WaitingPanes.svelte: @keyframes pass',
        // Linked panes
        'lib/components/NotePicture.svelte: @keyframes meet',
        // The map
        'lib/components/PaneMap.svelte: .animate(',
      ]),
    );
  });

  it('changes nothing that moves the rest of the page', () => {
    const inKeyframes = files.flatMap(({ text }) =>
      [...text.matchAll(/@keyframes [\w-]+ \{((?:[^{}]*\{[^{}]*\})*)/g)].flatMap(([, frames]) =>
        [...frames.matchAll(/([\w-]+)\s*:/g)].map(([, property]) => property),
      ),
    );
    const inTransitions = all(/\btransition: ([^;]+);/g).flatMap((found) =>
      found
        .replace(/^.*?: /, '')
        .split(/,(?![^(]*\))/)
        .map((part) => part.trim().split(/\s/)[0]),
    );
    const inScripts = all(/\.animate\(\{ (\w+):/g).map((found) => found.replace(/^.*?: /, ''));
    expect(inScripts.length).toBe(all(/(\.animate\()/g).length);
    expect(inKeyframes.length).toBeGreaterThan(5);
    expect(inTransitions.length).toBeGreaterThan(0);
    for (const property of [...inKeyframes, ...inTransitions, ...inScripts]) {
      expect(['transform', 'translate', 'clip-path', 'opacity', 'none']).toContain(property);
    }
  });

  it('is off for visitors who ask for less, in every component that has some', () => {
    const moving = files.filter(({ name, text }) => name.endsWith('.svelte') && /@keyframes|\.animate\(/.test(text));
    expect(moving.length).toBeGreaterThan(0);
    for (const { name, text } of moving) {
      expect(text, name).toMatch(/prefers-reduced-motion|watchReducedMotionPreference/);
    }
  });

  it('has one speed, the same in the script and the styles', () => {
    const [, duration, curve] = /--move: (\d+)ms cubic-bezier\(([^)]+)\)/.exec(
      files.find(({ name }) => name === 'app.css')!.text,
    )!;
    const map = files.find(({ name }) => name.endsWith('PaneMap.svelte'))!.text;
    expect(map).toContain(`const TIME = ${duration};`);
    expect(map).toContain(`cubic-bezier(${curve})`.replace(/0\./g, '.'));
  });
});
