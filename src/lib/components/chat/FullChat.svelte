<script lang="ts">
  // The chat as a whole page: every question and answer, oldest first, with the question box docked at
  // the bottom. It shows the same conversation as ChatPane.
  import { onMount, tick } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { canUseSpatialMotion } from '$lib/motion';
  import { phoneKeyboard } from '$lib/utils/phone-keyboard.svelte';
  import { loadAnswerParser } from './answer-parser.svelte';
  import Answer from './Answer.svelte';
  import { askInNewTab, isFramed, takeQuestion } from './arrival';
  import { conversation } from './conversation.svelte';
  import LimitReached from './LimitReached.svelte';
  import QuestionBox from './QuestionBox.svelte';
  import StorageNotice from './StorageNotice.svelte';
  import { SUGGESTED_QUESTIONS } from './suggested-questions';

  /** Without a saved conversation there is nothing to wait for. */
  let { mayHaveChat }: { mayHaveChat: boolean } = $props();

  const isEmpty = $derived(conversation.exchanges.length === 0 && !conversation.limit);
  const isLoading = $derived(
    isEmpty && (conversation.isArriving || (mayHaveChat && !conversation.isLoaded)),
  );
  const isOpening = $derived(isEmpty && !isLoading);

  let thread = $state<HTMLElement>();
  let box: QuestionBox;
  let dockHeight = $state(0);
  const keyboard = phoneKeyboard();

  onMount(() => {
    conversation.announcement = ''; // whatever happened on the page before
  });

  afterNavigate(({ type }) => {
    // Back has already returned to the place the reader left, unless there was no conversation yet.
    if (type !== 'popstate' || !conversation.isLoaded) void openAtNewest().then(takeUpQuestion);
  });

  /** A question from the portfolio's window. One from a link only waits in the box. */
  function takeUpQuestion() {
    const brought = takeQuestion();
    if (brought?.isAsked) void ask(brought.question, brought.noteSlug);
    else if (brought) conversation.draft ||= brought.question;
  }

  async function openAtNewest() {
    await conversation.load();
    await tick();
    toNewest();
    if (!thread) return;
    // The Markdown reader and the fonts change how tall the answers above are. Browsers that don't
    // hold on to the text on screen need another go, unless the reader has moved on.
    const place = window.scrollY;
    await Promise.all([loadAnswerParser(), document.fonts.ready]);
    await tick();
    if (window.scrollY === place) toNewest();
  }

  /** Puts the newest question at the top. The answer then grows below it, and nothing moves. */
  function toNewest(behavior: 'auto' | 'smooth' = 'auto') {
    const newest = thread?.lastElementChild;
    if (!newest) return;
    if (newest.previousElementSibling) newest.scrollIntoView({ behavior });
    else window.scrollTo({ top: 0, behavior });
  }

  async function ask(question: string, noteSlug: string | null = null) {
    if (isFramed) {
      if (!askInNewTab(question)) conversation.draft = question;
      return;
    }
    // A phone's keyboard would cover the answer.
    const staysInBox = box.hasFocus() && keyboard.height === 0;
    void loadAnswerParser();
    const answered = conversation.ask(question, noteSlug);
    await tick();
    if (!staysInBox) focusNewest();
    toNewest(canUseSpatialMotion() ? 'smooth' : 'auto');

    await answered;
    await tick();
    // The question that had the focus is gone, and the words about the limit are in its place.
    if (conversation.limit && document.activeElement === document.body) focusNewest();
  }

  function focusNewest() {
    thread?.lastElementChild?.querySelector('h3')?.focus({ preventScroll: true });
  }

  function startOver() {
    box.focus();
    window.scrollTo(0, 0);
  }
</script>

{#snippet noScript()}
  <noscript>
    <style>
      .chat .needs-script {
        display: none;
      }
    </style>
    <p class="intro">The chat needs JavaScript. You can still <a href="/notes">read all notes</a>.</p>
  </noscript>
{/snippet}

<section class="chat" aria-label="Ask the notes">
  <div
    class={['pane', { opening: isOpening }]}
    style:--dock="{dockHeight}px"
    style:--keyboard="{keyboard.height}px"
  >
    {#if isOpening}
      <div class="front">
        <h1>What do you want to know?</h1>
        <p class="intro">
          Answers come from the notes on this site, and show which ones they used. Questions about my work are
          answered from my portfolio.
        </p>
        {@render noScript()}
        <ul class="needs-script" aria-label="Questions to try">
          {#each SUGGESTED_QUESTIONS as question (question)}
            <li><button type="button" onclick={() => ask(question)}>{question}</button></li>
          {/each}
        </ul>
      </div>
    {:else}
      <h1 class="sr">Ask the notes</h1>
      {#if isLoading}
        <div class="front">
          {@render noScript()}
          <p class="intro needs-script" aria-busy="true">Loading your conversation.</p>
        </div>
      {:else}
        <button type="button" class="skip" onclick={() => box.focus()}>Skip to the question box</button>
        <h2 class="sr">Your conversation</h2>
        <div class="thread" bind:this={thread}>
          {#each conversation.exchanges as exchange (exchange.id)}
            <div class="turn"><Answer {exchange} inThread still onask={ask} /></div>
          {/each}
          {#if conversation.limit}
            <div class="turn"><LimitReached /></div>
          {/if}
        </div>
      {/if}
    {/if}

    <div class="dock" bind:offsetHeight={dockHeight}>
      <QuestionBox onask={ask} hideLabel bind:this={box} />
      <StorageNotice ondelete={startOver} label="New conversation" />
    </div>

    <!-- The only live region, as in ChatPane -->
    <p class="sr" role="status">{conversation.announcement}</p>
  </div>
</section>

<style>
  .chat {
    container: chat / inline-size;
    color: var(--on);
    font-family: var(--site);
  }

  /* `--out` and `--pad` as in ChatPane. The header is 76px tall, and 64px on a phone. */
  .pane {
    --out: 28px;
    --pad: 32px;
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: calc(100vh - 76px);
    min-height: calc(100dvh - 76px);
  }

  .pane::before {
    content: '';
    position: absolute;
    inset: 0 var(--out) 0 0;
    background: var(--chat);
    overflow-anchor: none; /* see ChatPane */
  }

  @container chat (min-width: 920px) {
    .pane {
      --out: 236px;
      --pad: 40px;
    }
  }

  /* Until the scripts know that a conversation is on its way. Set in app.html */
  :global(html.arriving) .opening .front {
    visibility: hidden;
  }

  .pane.opening {
    --out: 0px;
  }

  .front,
  .thread {
    position: relative;
    flex: 1;
    padding: 30px calc(var(--out) + var(--pad)) 20px var(--pad);
  }

  .front {
    display: flex;
    flex-direction: column;
    justify-content: center;
    width: min(100%, calc(900px + 2 * var(--pad)));
    margin: 0 auto;
  }

  h1 {
    margin: 0;
    font: 600 clamp(32px, 4vw, 52px) / 1.06 var(--site);
    letter-spacing: -0.03em;
  }

  .intro {
    max-width: 34em;
    margin: 12px 0 0;
    color: var(--on-soft);
    font-size: 19px;
  }

  .intro a {
    color: var(--on);
    text-decoration: underline;
  }

  ul {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 270px), 1fr));
    gap: 10px;
    margin: 30px 0 0;
    padding: 0;
    list-style: none;
  }

  li button {
    width: 100%;
    height: 100%;
    min-height: 92px;
    padding: 15px 17px 16px;
    border: 1px solid var(--on-line);
    background: none;
    color: var(--on);
    font: 600 18px/1.28 var(--site);
    text-align: left;
    cursor: pointer;
  }

  li button:hover {
    border-color: var(--on);
  }

  button:focus-visible,
  .intro a:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 2px;
  }

  .turn {
    scroll-margin-top: 20px;
  }

  .turn + .turn {
    margin-top: 22px;
  }

  /* Tall enough for its question to reach the top of the window, however short the answer is */
  .turn + .turn:last-child {
    min-height: calc(100vh - var(--dock) - 40px);
    min-height: calc(100dvh - var(--dock) - 40px);
  }

  /* What gets the focus stops above the dock, not behind it */
  .thread :global(:is(a, button, input, h3, [tabindex])) {
    scroll-margin-block: 20px calc(var(--dock) + var(--keyboard) + 12px);
  }

  /* The end of an answer, too, while the page follows it */
  .thread :global(.said) {
    scroll-margin-bottom: calc(var(--dock) + var(--keyboard) + 36px);
  }

  .dock {
    position: sticky;
    bottom: var(--keyboard);
    z-index: 4;
    margin-right: var(--out);
    padding: 14px var(--pad) calc(16px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--on-line);
    background: var(--chat);
  }

  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }

  /* Shown while it has the focus */
  .skip {
    position: absolute;
    top: 8px;
    left: var(--pad);
    z-index: 5;
    padding: 12px 18px;
    border: 0;
    background: var(--on);
    color: var(--chat);
    font: 600 17px var(--site);
  }

  .skip:not(:focus) {
    clip-path: inset(50%);
  }

  @media (max-width: 899px) {
    .pane {
      --pad: 16px;
      min-height: calc(100vh - 64px);
      min-height: calc(100dvh - 64px);
    }

    .front,
    .thread {
      padding-top: 20px;
    }

    .front {
      justify-content: flex-start;
    }

    li button {
      min-height: 0;
      font-size: 17px;
    }

    .dock {
      padding-top: 10px;
      padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px));
    }
  }
</style>
