#!/usr/bin/env node
// Finds one pane layout for every way that two to five notes can link, at two widths, and writes
// src/lib/utils/map-layouts.ts. Unlinked notes never overlap, and every title gets its own clear
// space. Linked notes overlap with clear space for the linking words, except in the densest patterns,
// where the links that don't fit are listed under the map.
//
// Run: node scripts/build-map-layouts.mjs   (about a minute; the result is the same every time)
//
// Ported from reference/UI/redesign-2026-12/combined/build/map-layouts.mjs. The order of the random
// draws and of the sums in cost() decides the result, so changing either changes every layout.
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';

const OUTPUT = new URL('../src/lib/utils/map-layouts.ts', import.meta.url);
const ROW_HEIGHT = 22;

// `title` and `word` list the smallest [width, height] that a title or a link's words fit in.
const SIZES = {
  wide: { columns: 10, maxRows: 20, title: [[3, 4], [4, 3]], word: [[2, 3], [3, 2]] },
  narrow: { columns: 6, maxRows: 34, title: [[3, 4], [4, 3]], word: [[2, 4], [3, 3]] },
};

const range = (n) => [...Array(n).keys()];

function pairsOf(n) {
  return range(n).flatMap((i) => range(n).slice(i + 1).map((j) => [i, j]));
}

function permutations(items) {
  if (items.length < 2) return [items];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

/** Every distinct way two to five notes can link, as "<notes>:<one bit per pair>". */
function linkPatterns() {
  const patterns = new Set();
  for (let n = 2; n <= 5; n++) {
    const pairs = pairsOf(n);
    const orders = permutations(range(n));
    for (let mask = 0; mask < 1 << pairs.length; mask++) {
      const linked = new Set();
      pairs.forEach(([i, j], k) => {
        if ((mask >> k) & 1) linked.add(`${i},${j}`).add(`${j},${i}`);
      });
      // Relabelled copies of one pattern share a key: the largest over all orders.
      let best = '';
      for (const order of orders) {
        const bits = pairs.map(([i, j]) => (linked.has(`${order[i]},${order[j]}`) ? 1 : 0));
        const key = `${n}:${bits.join('')}`;
        if (key > best) best = key;
      }
      patterns.add(best);
    }
  }
  return [...patterns];
}

/** Seeded random numbers (mulberry32), so every run gives the same layouts. */
function seededRandom(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Places the panes for one pattern at one width by simulated annealing. */
function solve(key, size) {
  const { columns, maxRows, title, word } = SIZES[size];
  const n = Number(key[0]);
  const pairs = pairsOf(n);
  const links = pairs.filter((_, i) => key[2 + i] === '1');
  const maskOf = ([a, b]) => (1 << a) | (1 << b);
  const linkMasks = new Set(links.map(maskOf));

  // Each title needs clear space on its own pane, and each link needs it on its overlap.
  const targets = [
    ...range(n).map((i) => ({ mask: 1 << i, shapes: title, weight: 26 })),
    ...links.map((link) => ({ mask: maskOf(link), shapes: word, weight: 18 })),
  ];

  // Each cell holds one bit for every pane that covers it.
  const grid = new Uint8Array(columns * maxRows);
  const bitCount = range(32).map((x) => x.toString(2).replace(/0/g, '').length);
  const sums = new Int16Array((columns + 1) * (maxRows + 1));
  const stride = columns + 1;

  /** The best share of any allowed shape that this target has to itself, from 0 to 1. */
  function bestFit({ mask, shapes }) {
    for (let y = 0; y < maxRows; y++) {
      for (let x = 0; x < columns; x++) {
        sums[(y + 1) * stride + x + 1] =
          sums[y * stride + x + 1] +
          sums[(y + 1) * stride + x] -
          sums[y * stride + x] +
          (grid[y * columns + x] === mask ? 1 : 0);
      }
    }
    let best = 0;
    for (const [w, h] of shapes) {
      for (let y = 0; y + h <= maxRows; y++) {
        for (let x = 0; x + w <= columns; x++) {
          const cells =
            sums[(y + h) * stride + x + w] -
            sums[y * stride + x + w] -
            sums[(y + h) * stride + x] +
            sums[y * stride + x];
          const share = cells / (w * h);
          if (share > best) {
            best = share;
            if (best === 1) return 1;
          }
        }
      }
    }
    return best;
  }

  function paint(panes) {
    grid.fill(0);
    panes.forEach(([x, y, w, h], i) => {
      for (let row = y; row < y + h; row++) {
        for (let col = x; col < x + w; col++) grid[row * columns + col] |= 1 << i;
      }
    });
  }

  function cost(panes) {
    paint(panes);
    let bottom = 0;
    let area = 0;
    for (const [, y, w, h] of panes) {
      bottom = Math.max(bottom, y + h);
      area += w * h;
    }
    let total = bottom * 1.1 + area * 0.03;
    for (let i = 0; i < bottom * columns; i++) {
      const mask = grid[i];
      const covering = bitCount[mask];
      if (!mask) total += 0.05;
      if (covering === 2 && !linkMasks.has(mask)) {
        total += 9;
      } else if (covering > 2) {
        total += 1.6;
        for (const [a, b] of pairs) {
          if ((mask >> a) & 1 && (mask >> b) & 1 && !linkMasks.has(maskOf([a, b]))) total += 9;
        }
      }
    }
    for (const target of targets) {
      const fit = bestFit(target);
      if (fit < 1) total += target.weight * (1.5 - fit);
    }
    return total;
  }

  let winner = null;
  let winnerCost = 1e9;
  const starts = n > 4 ? 9 : 6;
  const steps = n > 4 ? 42000 : 22000;
  for (let start = 0; start < starts; start++) {
    const random = seededRandom(start * 977 + 13);
    const between = (low, high) => low + Math.floor(random() * (high - low + 1));
    let current = range(n).map(() => {
      const w = between(3, Math.min(6, columns));
      const h = between(4, 9);
      return [between(0, columns - w), between(0, Math.min(maxRows, 18) - h), w, h];
    });
    let currentCost = cost(current);
    for (let step = 0; step < steps; step++) {
      const temperature = 9 * Math.pow(0.02, step / steps);
      const next = current.map((pane) => [...pane]);
      const pane = next[between(0, n - 1)];
      const move = random();
      if (move < 0.35) {
        pane[0] += between(-2, 2);
        pane[1] += between(-3, 3);
      } else if (move < 0.6) {
        pane[2] += between(-2, 2);
        pane[3] += between(-3, 3);
      } else if (move < 0.8) {
        const d = between(-2, 2);
        pane[0] += d;
        pane[2] -= d;
      } else if (move < 0.95) {
        const d = between(-2, 2);
        pane[1] += d;
        pane[3] -= d;
      } else {
        const other = next[between(0, n - 1)];
        const copy = [...pane];
        pane.splice(0, 4, ...other);
        other.splice(0, 4, ...copy);
      }
      const invalid = next.some(
        ([x, y, w, h]) => x < 0 || y < 0 || w < 3 || h < 4 || x + w > columns || y + h > maxRows,
      );
      if (invalid) continue;
      const nextCost = cost(next);
      if (nextCost < currentCost || random() < Math.exp((currentCost - nextCost) / temperature)) {
        current = next;
        currentCost = nextCost;
        if (currentCost < winnerCost) {
          winnerCost = currentCost;
          winner = next.map((p) => [...p]);
        }
      }
    }
  }

  const top = Math.min(...winner.map((pane) => pane[1]));
  for (const pane of winner) pane[1] -= top;
  paint(winner);

  /** The largest box that belongs to this target alone, or null if none is big enough. */
  function clearSpace({ mask, shapes }) {
    let best = null;
    let bestArea = 0;
    const isClear = (x, y, w, h) => {
      for (let row = y; row < y + h; row++) {
        for (let col = x; col < x + w; col++) if (grid[row * columns + col] !== mask) return false;
      }
      return true;
    };
    for (let y = 0; y < maxRows; y++) {
      for (let x = 0; x < columns; x++) {
        for (let w = 1; x + w <= columns; w++) {
          for (let h = 1; y + h <= maxRows && isClear(x, y, w, h); h++) {
            const fits = shapes.some(([minW, minH]) => w >= minW && h >= minH);
            if (fits && w * h > bestArea) {
              bestArea = w * h;
              best = [x, y, w, h];
            }
          }
        }
      }
    }
    return best;
  }

  const overlap = ([ax, ay, aw, ah], [bx, by, bw, bh]) =>
    ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;
  const words = links.map((link) => clearSpace({ mask: maskOf(link), shapes: word }));
  // Two panes overlap exactly when their notes link and the overlap has room for the linking words.
  const wordy = new Set(links.filter((_, i) => words[i]).map(maskOf));
  const wrong = pairs.some(
    ([a, b]) => overlap(winner[a], winner[b]) !== wordy.has(maskOf([a, b])),
  );

  return {
    key,
    size,
    wrong,
    layout: {
      rows: Math.max(...winner.map(([, y, , h]) => y + h)),
      panes: winner,
      titles: targets.slice(0, n).map(clearSpace),
      words,
    },
  };
}

/** Shares the jobs between worker threads and collects the results. */
async function solveAll(jobs) {
  const queue = [...jobs];
  const results = [];
  const threads = Math.max(2, Math.min(8, cpus().length - 2));
  await Promise.all(
    range(threads).map(
      () =>
        new Promise((resolve, reject) => {
          const worker = new Worker(fileURLToPath(import.meta.url));
          const next = () => {
            const job = queue.shift();
            if (job) {
              worker.postMessage(job);
              return;
            }
            void worker.terminate();
            resolve();
          };
          worker.on('message', (result) => {
            results.push(result);
            next();
          });
          worker.on('error', reject);
          next();
        }),
    ),
  );
  return results;
}

function toModule(results) {
  const entries = (size) =>
    results
      .filter((result) => result.size === size)
      .sort((a, b) => (a.key < b.key ? -1 : 1))
      .map(({ key, layout }) => `    '${key}': ${JSON.stringify(layout)},`)
      .join('\n');
  return `// Generated by scripts/build-map-layouts.mjs. Do not edit by hand.
//
// One layout for each way two to five notes can link, at two widths. Use layoutFor() in
// note-panes.ts to match notes to one. A key is the number of notes, then one bit for each pair
// (0-1, 0-2, ... 1-2, ...): 1 when the pair links.
//
// Boxes are [x, y, width, height] in grid cells. Neighbouring boxes can share an edge, so draw each
// one 2px in on every side: that gap is what keeps unlinked notes from touching.

export type LayoutBox = readonly [x: number, y: number, width: number, height: number];

export type LayoutWidth = 'wide' | 'narrow';

export type PaneLayout = {
  /** Height of the whole layout. */
  readonly rows: number;
  /** One pane for each note. */
  readonly panes: readonly LayoutBox[];
  /** Clear space for each note's title, on its own pane only. */
  readonly titles: readonly LayoutBox[];
  /**
   * Clear space for each link's words, on that overlap only. Null when the layout has no room for
   * the overlap: those two panes don't meet, so list the link under the map.
   */
  readonly words: readonly (LayoutBox | null)[];
};

/** Columns across the full width of the map. */
export const MAP_COLUMNS: Readonly<Record<LayoutWidth, number>> = { wide: ${SIZES.wide.columns}, narrow: ${SIZES.narrow.columns} };

/** Row height in pixels that the title and word spaces were sized for. */
export const MAP_ROW_HEIGHT = ${ROW_HEIGHT};

export const MAP_LAYOUTS: Readonly<Record<LayoutWidth, Readonly<Record<string, PaneLayout>>>> = {
  wide: {
${entries('wide')}
  },
  narrow: {
${entries('narrow')}
  },
};
`;
}

async function main() {
  const linkCount = (key) => key.split('1').length;
  const patterns = linkPatterns();
  // Hardest patterns first, so no thread is left with a long job at the end.
  const jobs = patterns
    .flatMap((key) => Object.keys(SIZES).map((size) => [key, size]))
    .sort(([a], [b]) => b[0] - a[0] || linkCount(b) - linkCount(a));
  const results = await solveAll(jobs);

  const names = (list) => list.map(({ size, key }) => `${size} ${key}`).join(', ');
  const wrong = results.filter((result) => result.wrong);
  const untitled = results.filter(({ layout }) => layout.titles.includes(null));
  if (wrong.length || untitled.length) {
    throw new Error(
      `Nothing written. Overlaps without a link or its words: ${names(wrong) || 'none'}. ` +
        `Titles without room: ${names(untitled) || 'none'}.`,
    );
  }

  writeFileSync(OUTPUT, toModule(results));
  const unplaced = results.filter(({ layout }) => layout.words.includes(null));
  console.log(`${patterns.length} link patterns, ${results.length} layouts.`);
  console.log(`With a link to list under the map: ${names(unplaced)}.`);
}

if (isMainThread) {
  await main();
} else {
  parentPort.on('message', ([key, size]) => parentPort.postMessage(solve(key, size)));
}
