import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaceClock } from '$lib/utils/answer-pacing';
import { AnswerFlow } from './answer-flow';
import type { Exchange } from './conversation.svelte';

const WORDS = 'The process keeps every note alive, so closing a page stops nothing at all.';
let time = 0;
let frame: (() => void) | null = null;
const clock: PaceClock = {
  now: () => time,
  requestFrame: (callback) => {
    frame = callback;
    return 1;
  },
  cancelFrame: () => (frame = null),
  isHidden: () => false,
  onHidden: () => () => {},
};
function pass(ms: number) {
  for (const end = time + ms; time < end; ) {
    time += 16;
    const run = frame;
    frame = null;
    run?.();
  }
}
const ask = (fields: Partial<Exchange> = {}): Exchange => ({
  id: 1,
  question: 'Why?',
  noteSlug: null,
  state: 'waiting',
  text: '',
  sources: [],
  extras: null,
  ...fields,
});
/** What the page does whenever something about the exchange changes. */
function change(flow: AnswerFlow, exchange: Exchange, fields: Partial<Exchange>, isNewest = true) {
  Object.assign(exchange, fields);
  flow.update(exchange, exchange.text, isNewest);
}

beforeEach(() => {
  time = 0;
  frame = null;
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  return () => vi.unstubAllGlobals();
});

describe('AnswerFlow', () => {
  it('paces what is shown, and leaves nothing behind at the end', () => {
    const flow = new AnswerFlow(clock);
    const exchange = ask();
    change(flow, exchange, {});
    expect(exchange.shown).toBe(0);
    change(flow, exchange, { state: 'writing', text: WORDS });
    expect(exchange.shown).toBe(3);
    pass(150);
    expect(exchange.shown).toBeGreaterThan(10);
    expect(exchange.shown).toBeLessThan(WORDS.length);
    change(flow, exchange, { state: 'done' });
    pass(300);
    expect(exchange.shown).toBe(WORDS.length);
    change(flow, exchange, {});
    expect(exchange.shown).toBeUndefined();
    expect(exchange.text).toBe(WORDS);
  });

  it('leaves an answer alone that was already there', () => {
    const flow = new AnswerFlow(clock);
    const exchange = ask();
    change(flow, exchange, { state: 'done', text: WORDS });
    expect(exchange.shown).toBeUndefined();
  });

  it('shows what arrived while the visitor was on another page, and goes on evenly', () => {
    const flow = new AnswerFlow(clock);
    const exchange = ask();
    change(flow, exchange, { state: 'writing', text: WORDS });
    expect(exchange.shown).toBe(WORDS.length);
    change(flow, exchange, { text: `${WORDS} ${WORDS}` });
    expect(exchange.shown).toBe(WORDS.length);
    pass(100);
    expect(exchange.shown).toBeGreaterThan(WORDS.length);
    flow.end(); // to the next page
    expect(exchange.shown).toBeUndefined();
  });

  it('stays where it was stopped, and starts from nothing when it is asked again', () => {
    const flow = new AnswerFlow(clock);
    const exchange = ask();
    change(flow, exchange, {});
    change(flow, exchange, { state: 'writing', text: WORDS });
    pass(100);
    const { shown } = exchange;
    change(flow, exchange, { state: 'stopped' });
    pass(500);
    flow.end();
    expect(exchange.shown).toBe(shown);
    change(flow, exchange, { state: 'waiting', text: '', shown: undefined });
    expect(exchange.shown).toBe(0);
    change(flow, exchange, { state: 'writing', text: WORDS });
    expect(exchange.shown).toBe(3);
  });

  it('shows the rest at once when it breaks off, or when there is a newer question under it', () => {
    for (const [state, isNewest] of [['cut-short', true], ['done', false]] as const) {
      const flow = new AnswerFlow(clock);
      const exchange = ask();
      change(flow, exchange, {});
      change(flow, exchange, { state: 'writing', text: WORDS });
      change(flow, exchange, { state }, isNewest);
      expect(exchange.shown).toBeUndefined();
    }
  });

  it('has no pace for visitors who ask for less motion, also from halfway', () => {
    const flow = new AnswerFlow(clock);
    const exchange = ask();
    change(flow, exchange, {});
    change(flow, exchange, { state: 'writing', text: WORDS });
    expect(exchange.shown).toBe(3);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    change(flow, exchange, { text: `${WORDS} Yes` });
    expect(exchange.shown).toBe(WORDS.length + 4);
  });
});
