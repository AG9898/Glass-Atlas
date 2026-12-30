<script module lang="ts">
  // The notes of the example slide in once in a visit, not again on every return to the page. Set in
  // the browser only: on the server every visitor would share it.
  let exampleHasMoved = false;
</script>

<script lang="ts">
  // The chat, with the newest answer on top and earlier ones folded up below it. What it shows lives
  // in conversation.svelte.ts, so every page shows the same conversation. It fits itself to the width
  // it is given.
  import { onMount, tick, type Snippet } from 'svelte';
  import type { ExampleAnswer, UsedNote } from '$lib/utils/chat-components';
  import { phoneKeyboard } from '$lib/utils/phone-keyboard.svelte';
  import { loadAnswerParser } from './answer-parser.svelte';
  import Answer from './Answer.svelte';
  import { askInNewTab, isFramed } from './arrival';
  import { conversation, isRunning, notesOf, type Exchange } from './conversation.svelte';
  import EarlierExchanges from './EarlierExchanges.svelte';
  import LimitReached from './LimitReached.svelte';
  import QuestionBox from './QuestionBox.svelte';
  import QuestionChips from './QuestionChips.svelte';
  import StorageNotice from './StorageNotice.svelte';
  import { SUGGESTED_QUESTIONS } from './suggested-questions';

  type Props = {
    /** In the page itself, or in the narrow column or the sheet of a note page. */
    place?: 'page' | 'column' | 'sheet';
    /** The note the visitor is reading, which the answers then take into account. */
    noteSlug?: string | null;
    questions?: readonly string[];
    label?: string;
    hideLabel?: boolean;
    /** An answer to show while there is no conversation. `loading` keeps room for one. */
    example?: ExampleAnswer | 'loading' | null;
    /**
     * Notes the page shows at both sides from 1240px, in place of the ones at the pane's edge. It gets
     * the notes of the answer that is shown, and whether they are `still`.
     */
    beside?: Snippet<[used: UsedNote[], still: boolean]>;
  };

  let {
    place = 'page',
    noteSlug = null,
    questions = SUGGESTED_QUESTIONS,
    label,
    hideLabel,
    example = null,
    beside,
  }: Props = $props();

  const exampleExchange = $derived.by(() => {
    if (!example || example === 'loading') return undefined;
    const { question, answer: text, extras } = example;
    // Its component remembers a choice, like that of any other answer.
    const exchange: Exchange = $state({
      id: 0,
      question,
      noteSlug: null,
      state: 'done',
      text,
      sources: [],
      extras,
    });
    return exchange;
  });

  // The answer on top: the newest, unless the visitor brings an earlier one back.
  const newest = $derived(conversation.exchanges[conversation.exchanges.length - 1]);
  const picked = $derived(conversation.exchanges.find(({ id }) => id === conversation.pickedId));
  // A refused question has no answer of its own, so everything before it folds up.
  const own = $derived(conversation.limit ? undefined : (picked ?? newest));
  // The example waits until it is known that there is no conversation, or it would come and go.
  const isEmpty = $derived(!conversation.limit && conversation.exchanges.length === 0);
  const shown = $derived(own ?? (isEmpty && conversation.isLoaded ? exampleExchange : undefined));
  const isExample = $derived(shown !== undefined && shown === exampleExchange);
  const isSettling = $derived(
    isEmpty && (example === 'loading' || (exampleExchange !== undefined && !conversation.isLoaded)),
  );
  const earlier = $derived(conversation.exchanges.filter((exchange) => exchange !== shown).reverse());
  /** "This note" in it is not the one on screen. */
  const isFromOtherNote = $derived(noteSlug !== null && Boolean(shown?.noteSlug) && shown?.noteSlug !== noteSlug);
  const kicker = $derived.by(() => {
    if (isExample) return 'An example';
    if (isFromOtherNote) return 'Asked on another note';
    return shown === newest && earlier.length > 0 ? 'Follow-up' : undefined;
  });

  // The notes of an answer slide in when it comes up while the page is open. An answer that was there
  // from the start is still.
  let still = $state(true);
  let lastId: number | undefined;
  $effect.pre(() => {
    if (!shown) return;
    if (isExample) {
      if (!exampleHasMoved) still = false;
      exampleHasMoved = true;
    } else if (isRunning(shown) || (lastId !== undefined && lastId !== shown.id)) still = false;
    lastId = shown.id;
  });

  let answer = $state<Answer>();
  let box: QuestionBox;
  let answers: HTMLElement;
  const keyboard = phoneKeyboard();

  onMount(() => {
    conversation.announcement = ''; // whatever happened on the page before
    void conversation.load();
  });

  export function focusBox() {
    box.focus();
  }

  async function ask(question: string) {
    if (isFramed) {
      if (!askInNewTab(question, noteSlug)) conversation.draft = question;
      return;
    }
    const isTyping = box.hasFocus();
    void loadAnswerParser();
    const answered = conversation.ask(question, noteSlug);
    await tick();
    // A phone's keyboard would cover the answer.
    if (isTyping && keyboard.height > 0) answer?.focus();
    // The button may be far below, and Safari doesn't focus a button that is pressed.
    else if (!isTyping) answer?.reveal();

    await answered;
    await tick();
    // The question that had the focus is gone, and the words about the limit are in its place.
    if (conversation.limit && document.activeElement === document.body) {
      answers.querySelector('h3')?.focus({ preventScroll: true });
    }
  }

  function pick(exchange: Exchange) {
    conversation.limit = null;
    conversation.pickedId = exchange.id;
    // The button is about to go, and the answer is further up.
    setTimeout(() => answer?.focus());
  }
</script>

<section class="chat" aria-label="Ask the notes">
  <div class={['pane', place, { beside: beside !== undefined }]}>
    <QuestionBox onask={ask} {label} {hideLabel} bind:this={box} />
    <StorageNotice ondelete={() => box.focus()} />
    <noscript>
      <style>
        .chat .try {
          display: none;
        }
        .chat .settling {
          min-height: 0;
        }
      </style>
      <p class="no-script">The chat needs JavaScript. You can still <a href="/notes">read all notes</a>.</p>
    </noscript>
    <div class="try" role="group" aria-label="Questions to try">
      <QuestionChips
        {questions}
        current={isFromOtherNote ? undefined : shown?.question}
        onask={ask}
        inOneLine={place === 'page'}
      />
    </div>

    <!-- The example is seen at rest first -->
    <div
      class={['answers', { settling: isSettling }]}
      style:--wait={isExample ? '400ms' : null}
      bind:this={answers}
    >
      <div class="middle">
        {#if conversation.limit}
          <LimitReached />
        {:else if shown}
          <Answer
            exchange={shown}
            {kicker}
            {still}
            notesBeside={beside !== undefined}
            onask={ask}
            bind:this={answer}
          />
        {/if}

        {#if earlier.length > 0}
          <EarlierExchanges exchanges={earlier} onpick={pick} />
        {/if}
      </div>
      {@render beside?.(shown ? notesOf(shown) : [], still)}
    </div>
    <p class="full"><a href="/ask">Open the full chat</a></p>

    <!-- The only live region. The answer itself isn't one: it would be read out piece by piece. -->
    <p class="status" role="status">{conversation.announcement}</p>
  </div>
</section>

<style>
  .chat {
    container: chat / inline-size;
    color: var(--on);
    font-family: var(--site);
  }

  /* `--out` is how far the used notes stick out, and `--pad` the space inside the edge */
  .pane {
    --out: 28px;
    --pad: 32px;
    position: relative;
    padding: 28px calc(var(--out) + var(--pad)) 34px var(--pad);
  }

  .pane::before {
    content: '';
    position: absolute;
    inset: 0 var(--out) 0 0;
    background: var(--chat);
    /* Browsers keep the text being read in place when something appears above it, but not if they can
       hold on to this box instead */
    overflow-anchor: none;
  }

  .pane > :global(*) {
    position: relative;
  }

  .try {
    margin-top: 18px;
  }

  /* Room for the example, so that what comes after the pane doesn't jump when it arrives */
  .settling {
    min-height: 100vh;
  }

  .full {
    margin: 24px 0 0;
    font-size: 16px;
  }

  .full a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    font-weight: 400;
  }

  .no-script {
    max-width: 36em;
    margin: 12px 0 0;
    font-size: 19px;
    line-height: 1.52;
  }

  a {
    color: inherit;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  a:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 2px;
  }

  .pane > .status {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }

  @media (max-width: 899px) {
    .pane {
      --pad: 16px;
      padding-top: 22px;
    }
  }

  /* The note's own pane lies over the first 18px */
  .pane.column {
    --pad: 26px;
    padding-left: 34px;
  }

  /* From edge to edge, under the sheet's title */
  .pane.sheet {
    --out: 0px;
    padding-top: 10px;
  }

  @media (max-width: 899px) {
    .pane.sheet {
      --pad: 20px;
    }
  }

  @container chat (min-width: 920px) {
    .pane {
      --out: 236px;
      --pad: 40px;
    }
  }

  /* Between the notes of the page, which reach `--reach` into the pane. They start next to the answer,
     and make the pane taller when they need more room than the answer does. */
  @media (min-width: 1240px) {
    .pane.beside {
      --out: 0px;
      --pad: 34px;
      --reach: 122px;
      padding-top: 34px;
      padding-bottom: 38px;
    }

    .beside .answers {
      display: grid;
      grid-template-columns: calc(var(--reach) - 6px) minmax(0, 1fr) calc(var(--reach) - 6px);
    }

    .beside .middle {
      grid-column: 2;
    }
  }
</style>
