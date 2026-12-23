<script lang="ts">
  // The chat, with the newest answer on top and earlier ones folded up below it. What it shows lives
  // in conversation.svelte.ts, so every page shows the same conversation. It fits itself to the width
  // it is given.
  import { onMount } from 'svelte';
  import { loadAnswerParser } from './answer-parser.svelte';
  import Answer from './Answer.svelte';
  import { conversation, type Exchange } from './conversation.svelte';
  import EarlierExchanges from './EarlierExchanges.svelte';
  import QuestionBox from './QuestionBox.svelte';
  import QuestionChips from './QuestionChips.svelte';
  import StorageNotice from './StorageNotice.svelte';
  import { SUGGESTED_QUESTIONS } from './suggested-questions';

  type Props = {
    /** The note the visitor is reading, which the answers then take into account. */
    noteSlug?: string | null;
    questions?: readonly string[];
    label?: string;
    hideLabel?: boolean;
  };

  let { noteSlug = null, questions = SUGGESTED_QUESTIONS, label, hideLabel }: Props = $props();

  // The answer on top: the newest, unless the visitor brings an earlier one back.
  const newest = $derived(conversation.exchanges[conversation.exchanges.length - 1]);
  const picked = $derived(conversation.exchanges.find(({ id }) => id === conversation.pickedId));
  // A refused question has no answer of its own, so everything before it folds up.
  const shown = $derived(conversation.limit ? undefined : (picked ?? newest));
  const earlier = $derived(conversation.exchanges.filter((exchange) => exchange !== shown).reverse());
  const isFollowUp = $derived(shown === newest && earlier.length > 0);

  let answer = $state<Answer>();
  let box: QuestionBox;

  onMount(() => {
    conversation.announcement = ''; // whatever happened on the page before
    void conversation.load();
  });

  function ask(question: string) {
    void loadAnswerParser();
    void conversation.ask(question, noteSlug);
  }

  function pick(exchange: Exchange) {
    conversation.limit = null;
    conversation.pickedId = exchange.id;
    // The button is about to go, and the answer is further up.
    setTimeout(() => answer?.focus());
  }
</script>

<section class="chat" aria-label="Ask the notes">
  <div class="pane">
    <QuestionBox onask={ask} {label} {hideLabel} bind:this={box} />
    <StorageNotice ondelete={() => box.focus()} />
    <noscript>
      <style>
        .chat .try {
          display: none;
        }
      </style>
      <p class="no-script">The chat needs JavaScript. You can still <a href="/notes">read all notes</a>.</p>
    </noscript>
    <div class="try" role="group" aria-label="Questions to try">
      <QuestionChips {questions} current={shown?.question} onask={ask} inOneLine />
    </div>

    {#if conversation.limit}
      <div class="limit">
        <h3>That’s all for now</h3>
        <p>{conversation.limit} Your question is still in the box.</p>
        <p><a href="/notes">See all notes</a></p>
      </div>
    {:else if shown}
      <Answer
        exchange={shown}
        kicker={isFollowUp ? 'Follow-up' : undefined}
        onask={ask}
        bind:this={answer}
      />
    {/if}

    {#if earlier.length > 0}
      <EarlierExchanges exchanges={earlier} onpick={pick} />
    {/if}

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

  .limit {
    padding-top: 34px;
  }

  .limit h3 {
    margin: 0;
    font: 600 30px/1.18 var(--site);
    letter-spacing: -0.018em;
  }

  .limit p,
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

    .limit {
      padding-top: 28px;
    }

    .limit h3 {
      font-size: 25px;
    }

    .limit p {
      font-size: 18px;
    }
  }

  @container chat (min-width: 920px) {
    .pane {
      --out: 236px;
      --pad: 40px;
    }
  }
</style>
