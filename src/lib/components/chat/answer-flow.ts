// Shows an answer that is arriving as an even flow of words. Only `exchange.shown` is paced: the text
// itself is always whole.
import { prefersReducedMotion } from '$lib/motion';
import { createPacer, type PaceClock, type Pacer } from '$lib/utils/answer-pacing';
import { isRunning, type Exchange } from './conversation.svelte';

export class AnswerFlow {
  #exchange: Exchange | undefined;
  #pacer: Pacer | undefined;
  readonly #clock: PaceClock | undefined;

  constructor(clock?: PaceClock) {
    this.#clock = clock;
  }

  /**
   * Call it whenever `exchange` changes. `words` is all there is to read of it so far. An answer that was
   * there already, that broke off, or that isn't the `isNewest` any more, shows whole.
   */
  update(exchange: Exchange, words: string, isNewest: boolean): void {
    const isNowRunning = isRunning(exchange);
    if (exchange !== this.#exchange) this.end();
    this.#exchange = exchange;

    if (!this.#pacer) {
      if (!isNowRunning) return;
      exchange.shown = 0;
      this.#pacer = createPacer((length) => (exchange.shown = length), {
        isInstant: prefersReducedMotion,
        clock: this.#clock,
      });
      if (words) {
        this.#pacer.push(words);
        this.#pacer.flush();
      }
    }
    if (exchange.state === 'stopped') return this.end();
    this.#pacer.push(words);
    if (exchange.state === 'done') this.#pacer.finish();
    if (!isNewest || (!isNowRunning && exchange.state !== 'done')) this.#pacer.flush();
    if (!isNowRunning && (exchange.shown ?? 0) >= words.length) this.end();
  }

  /** Call it when the answer goes off the screen, too. There it has nothing to wait for. */
  end(): void {
    this.#pacer?.stop();
    this.#pacer = undefined;
    if (this.#exchange && this.#exchange.state !== 'stopped') this.#exchange.shown = undefined;
  }
}
