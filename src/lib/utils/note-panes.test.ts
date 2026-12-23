import { describe, expect, it } from 'vitest';
import { MAP_COLUMNS, MAP_LAYOUTS, type LayoutBox, type LayoutWidth } from './map-layouts';
import {
  chain,
  layoutFor,
  mapSet,
  topicColour,
  topicTint,
  withUsedNotes,
  type NoteLink,
  type TopicColour,
} from './note-panes';
import { CATEGORIES, type Category } from './note-taxonomy';

const WIDTHS: LayoutWidth[] = ['wide', 'narrow'];

const pairsOf = (slugs: string[]) =>
  slugs.flatMap((a, i) => slugs.slice(i + 1).map((b): [string, string] => [a, b]));
const link = ([sourceSlug, targetSlug]: [string, string]): NoteLink => ({ sourceSlug, targetSlug });
const id = (a: string, b: string) => [a, b].sort().join('|');

/** Every way each of two to five named notes can link: 2 + 8 + 64 + 1,024 sets. */
const everyLinkSet = [2, 3, 4, 5].flatMap((count) => {
  const slugs = ['a', 'b', 'c', 'd', 'e'].slice(0, count);
  const pairs = pairsOf(slugs);
  return Array.from({ length: 1 << pairs.length }, (_, mask) => ({
    slugs,
    linked: pairs.filter((_, i) => (mask >> i) & 1),
  }));
});

const cellsOf = ([x, y, w, h]: LayoutBox) => {
  const cells: string[] = [];
  for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) cells.push(`${col},${row}`);
  return cells;
};

describe('topicColour', () => {
  const expected: Record<Category, TopicColour> = {
    architecture: 'blue',
    backend: 'blue',
    databases: 'blue',
    tooling: 'amber',
    engineering: 'amber',
    frontend: 'amber',
    process: 'pink',
    leadership: 'pink',
    career: 'pink',
    devops: 'green',
    security: 'green',
    testing: 'green',
  };

  it.each(CATEGORIES)('gives %s its colour', (category) => {
    expect(topicColour(category)).toBe(expected[category]);
    expect(topicTint(category)).toBe(`var(--topic-${expected[category]})`);
  });

  it.each([null, undefined, '', 'gardening', 'Tooling', 'constructor', '__proto__'])(
    'falls back to blue for %s',
    (category) => {
      expect(topicColour(category)).toBe('blue');
      expect(topicTint(category)).toBe('var(--topic-blue)');
    },
  );
});

describe('map layouts', () => {
  it('has one layout for each of the 51 link patterns at both widths, and no others', () => {
    for (const width of WIDTHS) {
      const keys = Object.keys(MAP_LAYOUTS[width]);
      const used = new Set(
        everyLinkSet.map(({ slugs, linked }) => {
          const words = layoutFor(slugs, linked.map(link))?.[width].words;
          return keys.find((key) => MAP_LAYOUTS[width][key].words === words);
        }),
      );
      expect([...used].sort()).toEqual(keys.sort());
      expect(keys).toHaveLength(51);
    }
  });

  it.each(WIDTHS)('keeps every rule for every set of links, at the %s width', (width) => {
    const broken: string[] = [];
    for (const { slugs, linked } of everyLinkSet) {
      const layout = layoutFor(slugs, linked.map(link));
      if (!layout) throw new Error('No layout');
      const { rows, panes, titles, words } = layout[width];
      const fail = (what: string) => broken.push(`${what}: ${slugs.length} notes, ${linked.join(' ')}`);

      // The links are the ones given, once each.
      const wanted = linked.map(([a, b]) => id(a, b)).sort();
      if (layout.links.map(([a, b]) => id(a, b)).sort().join() !== wanted.join()) fail('links');
      if (panes.length !== slugs.length || titles.length !== slugs.length) fail('count');
      if (words.length !== linked.length) fail('words count');

      // Who covers each cell.
      const covering = new Map<string, string[]>();
      panes.forEach((pane, i) => {
        const [x, y, w, h] = pane;
        if (x < 0 || y < 0 || x + w > MAP_COLUMNS[width] || y + h > rows) fail('outside');
        for (const cell of cellsOf(pane)) covering.set(cell, [...(covering.get(cell) ?? []), slugs[i]]);
      });

      // Unlinked notes never share a cell.
      for (const notes of covering.values()) {
        for (const [a, b] of pairsOf(notes)) if (!wanted.includes(id(a, b))) fail(`overlap ${a}${b}`);
      }

      // Each title sits on its own pane alone, and each link's words on that overlap alone.
      titles.forEach((box, i) => {
        if (!box || cellsOf(box).some((cell) => covering.get(cell)?.join() !== slugs[i])) fail('title');
      });
      words.forEach((box, i) => {
        const [a, b] = layout.links[i];
        const alone = (cell: string) => {
          const notes = covering.get(cell) ?? [];
          return notes.length === 2 && notes.includes(a) && notes.includes(b);
        };
        if (box && !cellsOf(box).every(alone)) fail('words');
        // No room for the words means no overlap either, so an overlap is never left unexplained.
        if (!box && [...covering.values()].some((n) => n.includes(a) && n.includes(b))) fail('silent overlap');
      });
    }
    expect(everyLinkSet).toHaveLength(1098);
    expect(broken).toEqual([]);
  });

  it('finds room for the words of every link except in the densest patterns', () => {
    for (const width of WIDTHS) {
      for (const [key, layout] of Object.entries(MAP_LAYOUTS[width])) {
        if (layout.words.includes(null)) expect(layout.words.length, key).toBeGreaterThanOrEqual(5);
      }
    }
  });
});

describe('layoutFor', () => {
  it('ignores direction, repeats, self-links and links to other notes', () => {
    const once = layoutFor(['a', 'b', 'c'], [link(['a', 'b'])]);
    const messy = layoutFor(
      ['a', 'b', 'c'],
      [link(['b', 'a']), link(['a', 'b']), link(['c', 'c']), link(['c', 'elsewhere'])],
    );
    expect(messy).toEqual(once);
    expect(once?.links).toHaveLength(1);
  });

  it('has nothing for fewer than two notes, more than five, or repeated notes', () => {
    expect(layoutFor([], [])).toBeNull();
    expect(layoutFor(['a'], [])).toBeNull();
    expect(layoutFor(['a', 'b', 'c', 'd', 'e', 'f'], [])).toBeNull();
    expect(layoutFor(['a', 'a'], [])).toBeNull();
  });
});

describe('mapSet', () => {
  const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

  it('keeps every note up to five, in order, without repeats', () => {
    expect(mapSet(['c', 'a', 'c', 'b'], [])).toEqual({ kept: ['c', 'a', 'b'], left: [] });
    expect(mapSet(seven.slice(0, 5), [])).toEqual({ kept: seven.slice(0, 5), left: [] });
    expect(mapSet([], [])).toEqual({ kept: [], left: [] });
  });

  it('keeps the five that link most and says which were left out', () => {
    // g links to four notes; a and d link to nothing.
    const links = [['g', 'b'], ['g', 'c'], ['g', 'e'], ['f', 'g']].map(([a, b]) => link([a, b]));
    expect(mapSet(seven, links)).toEqual({ kept: ['b', 'c', 'e', 'f', 'g'], left: ['a', 'd'] });
  });

  it('counts linked notes, not links, and only links inside the set', () => {
    const links = [
      ...[['b', 'c'], ['c', 'd'], ['d', 'e'], ['e', 'f'], ['f', 'b']].map(([a, b]) => link([a, b])),
      // a: one note, linked both ways and repeated, plus links to notes that aren't in the set.
      ...[['a', 'b'], ['b', 'a'], ['a', 'b'], ['a', 'x'], ['a', 'y'], ['a', 'z']].map(([a, b]) => link([a, b])),
    ];
    expect(mapSet(seven.slice(0, 6), links).left).toEqual(['a']);
  });

  it('keeps the first five when no notes link, or all do', () => {
    const expected = { kept: seven.slice(0, 5), left: ['f', 'g'] };
    expect(mapSet(seven, [])).toEqual(expected);
    expect(mapSet(seven, pairsOf(seven).map(link))).toEqual(expected);
  });
});

describe('chain', () => {
  const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const meetings = (order: string[], links: NoteLink[], columnStart?: number) =>
    order.filter(
      (slug, i) =>
        i > 0 &&
        i !== columnStart &&
        links.some((l) => id(l.sourceSlug, l.targetSlug) === id(order[i - 1], slug)),
    ).length;

  it('puts linked notes next to each other and keeps the newest first', () => {
    const links = [['a', 'd'], ['b', 'd'], ['c', 'b']].map(([a, b]) => link([a, b]));
    expect(chain(['a', 'b', 'c', 'd'], links)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('leaves the order alone when no notes link, or all do', () => {
    expect(chain(seven, [])).toEqual(seven);
    expect(chain(seven, pairsOf(seven).map(link))).toEqual(seven);
  });

  it('handles zero, one and two notes', () => {
    expect(chain([], [])).toEqual([]);
    expect(chain(['a'], [])).toEqual(['a']);
    expect(chain(['a', 'b'], [link(['b', 'a'])])).toEqual(['a', 'b']);
  });

  it('does not count a pair split across two columns', () => {
    const links = [['a', 'b'], ['b', 'c'], ['c', 'd']].map(([a, b]) => link([a, b]));
    const given = ['a', 'c', 'b', 'd'];
    expect(chain(given, links)).toEqual(['a', 'b', 'c', 'd']);
    const split = chain(given, links, 2);
    expect(split).toEqual(['a', 'b', 'c', 'd']);
    expect(meetings(split, links, 2)).toBe(2);
    expect(chain(['a', 'b', 'c'], [link(['b', 'c'])], 1)).toEqual(['a', 'b', 'c']);
    expect(chain(['a', 'b', 'c'], [link(['a', 'c'])], 2)).toEqual(['a', 'c', 'b']);
  });

  it('is the best order, the same every time, whatever order or direction the links come in', () => {
    const links = [['a', 'e'], ['e', 'b'], ['g', 'b'], ['c', 'g'], ['f', 'd']].map(([a, b]) => link([a, b]));
    const order = chain(seven, links, 3);
    expect(order[0]).toBe('a');
    expect([...order].sort()).toEqual(seven);
    // Five links make a run of five notes and a run of two, so the break after three costs one.
    expect(meetings(order, links, 3)).toBe(4);
    const flipped = [...links].reverse().map((l) => ({ sourceSlug: l.targetSlug, targetSlug: l.sourceSlug }));
    expect(chain(seven, flipped, 3)).toEqual(order);
    expect(seven).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  });

  it('stays fast at seven notes and only moves the first seven', () => {
    const many = Array.from({ length: 40 }, (_, i) => `note-${i}`);
    const links = [link(['note-0', 'note-6']), link(['note-0', 'note-39'])];
    const started = performance.now();
    const order = chain(many, links);
    expect(performance.now() - started).toBeLessThan(250);
    expect(order.slice(0, 2)).toEqual(['note-0', 'note-6']);
    expect(order.slice(7)).toEqual(many.slice(7));
    expect([...order].sort()).toEqual([...many].sort());
  });
});

describe('withUsedNotes', () => {
  const notes = (slugs: string) => [...slugs].map((slug) => ({ slug }));
  const after = (latest: string, used: string) =>
    withUsedNotes(notes(latest), notes(used))
      .map(({ slug }) => slug)
      .join('');

  it('changes nothing when the used notes are among the latest', () => {
    expect(after('abcdefg', '')).toBe('abcdefg');
    expect(after('abcdefg', 'gb')).toBe('abcdefg');
  });

  it('puts an older note in the place of the oldest one that was not used', () => {
    expect(after('abcdefg', 'x')).toBe('abcdefx');
    expect(after('abcdefg', 'xgy')).toBe('abcdyxg');
  });

  it('shows every used note, and lets the newest go last', () => {
    expect(after('abcdefg', 'tuvwxy')).toBe('ayxwvut');
    expect(after('abcdefg', 'tuvwxyz')).toBe('zyxwvut');
  });

  it('adds them when there are no others, as when the notes could not be loaded', () => {
    expect(after('', 'xy')).toBe('xy');
    expect(after('a', 'xy')).toBe('xy');
  });
});
