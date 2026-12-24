import { describe, expect, it } from 'vitest';
import { createPacer, FINISH_MS, MAX_LAG_MS, WORD_WAIT_MS } from './answer-pacing';

const FRAME = 16;
const WORDS = 'The process keeps every shell alive, so closing a window stops nothing at all. '.repeat(40);

/** A pacer in a browser where time passes by hand. */
function start({ isInstant = false } = {}) {
  let time = 1000;
  let isHidden = false;
  let hide = () => {};
  let isListening = true;
  let frame: (() => void) | null = null;
  const shows: { at: number; length: number }[] = [];
  const pacer = createPacer((length) => shows.push({ at: time, length }), {
    isInstant: () => isInstant,
    clock: {
      now: () => time,
      requestFrame: (callback) => {
        expect(frame, 'one frame at a time').toBeNull();
        frame = callback;
        return 1;
      },
      cancelFrame: () => (frame = null),
      isHidden: () => isHidden,
      onHidden: (callback) => {
        hide = callback;
        return () => (isListening = false);
      },
    },
  });
  return {
    pacer,
    shows,
    get shown() {
      return shows.length ? shows[shows.length - 1].length : 0;
    },
    get isIdle() {
      return frame === null;
    },
    get isListening() {
      return isListening;
    },
    now: () => time,
    pass(ms: number, step = FRAME) {
      for (const end = time + ms; time < end; ) {
        time = Math.min(end, time + step);
        const run = frame;
        frame = null;
        run?.();
      }
    },
    hide() {
      isHidden = true;
      hide();
    },
  };
}

/** Lumps of 3 to 200 characters, 20 to 600 ms apart. */
function getLumps(text: string, seed: number) {
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const lumps: { end: number; wait: number }[] = [];
  for (let end = 0; end < text.length; ) {
    end = Math.min(text.length, end + 3 + Math.floor(random() * 198));
    lumps.push({ end, wait: 20 + Math.floor(random() * 581) });
  }
  return lumps;
}

describe('createPacer', () => {
  it('shows the first word at once, and whole words after that', () => {
    const t = start();
    t.pacer.push(WORDS.slice(0, 200));
    expect(t.shown).toBe('The'.length);
    t.pass(1000);
    expect(t.shows.length).toBeGreaterThan(15);
    for (const { length } of t.shows.slice(0, -1)) expect(WORDS[length]).toBe(' ');
    expect(t.shown).toBe(200);
    expect(t.isIdle).toBe(true);
  });

  it('goes evenly between lumps, without a lump of its own', () => {
    const t = start();
    t.pacer.push(WORDS.slice(0, 160));
    t.pass(MAX_LAG_MS);
    const added = t.shows.slice(1).map(({ length }, i) => length - t.shows[i].length);
    // Two words at most: 160 characters in 25 frames is 6.4 for each.
    expect(Math.max(...added)).toBeLessThanOrEqual(14);
    const half = t.shows.filter(({ at }) => at <= 1000 + MAX_LAG_MS / 2).pop()!;
    expect(half.length).toBeGreaterThan(65);
    expect(half.length).toBeLessThan(95);
  });

  it.each([1, 2, 3, 4, 5])('is never further behind than promised (%i)', (seed) => {
    const t = start();
    const arrived: { end: number; at: number }[] = [];
    for (const { end, wait } of getLumps(WORDS, seed)) {
      t.pacer.push(WORDS.slice(0, end));
      arrived.push({ end, at: t.now() });
      t.pass(wait);
    }
    t.pacer.finish();
    t.pass(FINISH_MS + FRAME);
    expect(t.shown).toBe(WORDS.length);
    for (const { end, at } of arrived) {
      // Up to its last whole word.
      const whole = WORDS.lastIndexOf(' ', end);
      const shownAt = t.shows.find(({ length }) => length >= whole)!.at;
      expect(shownAt - at).toBeLessThanOrEqual(MAX_LAG_MS + FRAME);
    }
  });

  it('keeps up when a great deal arrives at once', () => {
    const t = start();
    t.pacer.push(WORDS);
    t.pass(MAX_LAG_MS + FRAME);
    expect(t.shown).toBeGreaterThanOrEqual(WORDS.trimEnd().length);
  });

  it('shows the rest quickly once the answer is complete', () => {
    const t = start();
    t.pacer.push(WORDS.slice(0, 1003));
    t.pass(20);
    t.pacer.finish();
    t.pass(FINISH_MS + FRAME);
    expect(t.shown).toBe(1003);
    expect(t.isIdle).toBe(true);
  });

  it('holds half a word back, but not for long', () => {
    const t = start();
    t.pacer.push("I'm buil");
    t.pass(WORD_WAIT_MS - 2 * FRAME);
    expect(t.shown).toBe(3);
    t.pacer.push("I'm building it");
    t.pass(100);
    expect(t.shown).toBe(12);
    t.pass(WORD_WAIT_MS);
    expect(t.shown).toBe(15);
    expect(t.isIdle).toBe(true);
  });

  it("doesn't wait for the end of something very long, or split an emoji", () => {
    for (const step of [5, 7, 11, 13, 16, 17]) {
      const t = start();
      t.pacer.push('🙂'.repeat(100));
      t.pass(200, step);
      expect(t.shown).toBeGreaterThan(24);
      for (const { length } of t.shows) expect(length % 2).toBe(0);
    }
  });

  it('goes at once with reduced motion', () => {
    const t = start({ isInstant: true });
    t.pacer.push('Half a wor');
    expect(t.shown).toBe(10);
    t.pacer.push('Half a word and more');
    expect(t.shown).toBe(20);
    expect(t.isIdle).toBe(true);
  });

  it('holds nothing back in a hidden tab, where there are no frames', () => {
    const t = start();
    t.pacer.push(WORDS.slice(0, 300));
    t.hide();
    expect(t.shown).toBe(300);
    t.pacer.push(WORDS.slice(0, 407));
    expect(t.shown).toBe(407);
    expect(t.isIdle).toBe(true);
  });

  it('shows everything when flushed, and goes on from there', () => {
    const t = start();
    t.pacer.push(WORDS.slice(0, 300));
    t.pacer.flush();
    expect(t.shown).toBe(300);
    t.pass(50);
    t.pacer.push(WORDS.slice(0, 500));
    expect(t.shown).toBe(300);
    t.pass(MAX_LAG_MS + WORD_WAIT_MS);
    expect(t.shown).toBe(500);
  });

  it('stays where it is once stopped', () => {
    const t = start();
    t.pacer.push(WORDS.slice(0, 300));
    t.pass(100);
    const { shown } = t;
    t.pacer.stop();
    t.pacer.push(WORDS);
    t.pacer.flush();
    t.pacer.finish();
    t.pass(1000);
    expect(t.shown).toBe(shown);
    expect(t.isListening).toBe(false);
  });
});
