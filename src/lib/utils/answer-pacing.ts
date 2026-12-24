// An answer arrives in uneven lumps. This turns it into an even flow of words: text in, and out comes
// how much of it to show. The guide on adenguo.com uses the same rules (guidePacing.ts there), so a
// change here belongs there too.

/** Nothing is shown later than this after it came. */
export const MAX_LAG_MS = 400;
/** The same, once the answer is complete. */
export const FINISH_MS = 250;
/** Characters per millisecond. Slower than this looks like a slow answer. */
const MIN_SPEED = 0.12;
/** A word without a space after it waits this long for the rest of it. */
export const WORD_WAIT_MS = 250;
/** Such as an address, which would otherwise wait for its end. */
const LONG_WORD = 24;

export type PaceClock = {
  now: () => number;
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
  isHidden: () => boolean;
  /** Returns how to stop listening. */
  onHidden: (callback: () => void) => () => void;
};

const browserClock: PaceClock = {
  now: () => performance.now(),
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (id) => cancelAnimationFrame(id),
  isHidden: () => document.hidden,
  onHidden: (callback) => {
    const listener = () => document.hidden && callback();
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  },
};

export type Pacer = {
  /** All the text so far. Each time, it has to begin with what it was before. */
  push: (text: string) => void;
  /** Nothing more is coming, so show the rest soon. */
  finish: () => void;
  /** Shows everything now. */
  flush: () => void;
  /** Shows nothing more, ever. Call it when the text goes away. */
  stop: () => void;
};

/**
 * `onShow` gets the number of characters to show each time it grows. It runs during `push` for the
 * first words, and otherwise at most once a frame. While `isInstant` says so, for reduced motion, and in
 * a hidden tab, everything shows as it comes.
 */
export function createPacer(
  onShow: (length: number) => void,
  { isInstant = () => false, clock = browserClock }: { isInstant?: () => boolean; clock?: PaceClock } = {},
): Pacer {
  let text = '';
  let shown = 0;
  /** How far the flow has come. What shows is this, back to the end of a word. */
  let reached = 0;
  /** Where each piece that isn't shown yet ends, and when it has to be there. */
  let waiting: { end: number; due: number }[] = [];
  let steppedAt = 0;
  let arrivedAt = 0;
  let isFinished = false;
  let isStopped = false;
  let frame: number | null = null;

  function show(length: number) {
    if (length <= shown) return;
    shown = length;
    onShow(length);
  }

  function schedule() {
    if (frame === null && !isStopped && shown < text.length) frame = clock.requestFrame(step);
  }

  function cancel() {
    if (frame !== null) clock.cancelFrame(frame);
    frame = null;
  }

  function step() {
    frame = null;
    const now = clock.now();
    // The slowest pace that still gets every piece there in time. It stays the same until more arrives,
    // which is what makes the flow even.
    const speed = Math.max(
      MIN_SPEED,
      ...waiting.map(({ end, due }) => (end - reached) / Math.max(due - steppedAt, 1)),
    );
    reached = Math.min(text.length, reached + speed * (now - steppedAt));
    waiting = waiting.filter(({ end }) => end > reached);
    steppedAt = now;
    show(getWordEnd(now));
    schedule();
  }

  function getWordEnd(now: number): number {
    const limit = Math.floor(reached);
    if (limit === text.length && (isFinished || now - arrivedAt >= WORD_WAIT_MS)) return limit;
    let end = limit;
    while (end > shown && !/\s/.test(text[end] ?? '')) end--;
    if (end > shown || limit - shown <= LONG_WORD) return end;
    // Not between the two halves of an emoji.
    return /[\uD800-\uDBFF]/.test(text[limit - 1]) ? limit - 1 : limit;
  }

  function flush() {
    if (isStopped) return;
    cancel();
    waiting = [];
    reached = text.length;
    show(text.length);
  }

  const stopListening = clock.onHidden(flush);

  return {
    push(next) {
      if (isStopped || next.length <= text.length) return;
      const now = clock.now();
      text = next;
      arrivedAt = now;
      if (isInstant() || clock.isHidden()) return flush();
      if (frame === null) steppedAt = now;
      waiting.push({ end: text.length, due: now + (isFinished ? FINISH_MS : MAX_LAG_MS) });
      if (shown === 0) {
        reached = Math.max(reached, /^\s*\S+(?=\s)/.exec(text)?.[0].length ?? 0);
        show(reached);
      }
      schedule();
    },
    finish() {
      isFinished = true;
      const due = clock.now() + FINISH_MS;
      waiting = waiting.map((piece) => ({ ...piece, due: Math.min(piece.due, due) }));
      schedule();
    },
    flush,
    stop() {
      isStopped = true;
      cancel();
      stopListening();
    },
  };
}
