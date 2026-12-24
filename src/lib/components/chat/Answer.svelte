<script lang="ts">
  // One question and whatever came back, in any of its states (docs/styleguide.md section 4.3).
  import { numberWord } from '$lib/utils/note-text';
  import AnswerComponent from './AnswerComponent.svelte';
  import AnswerText from './AnswerText.svelte';
  import { conversation, isRunning, notesOf, type Exchange } from './conversation.svelte';
  import FoundPassages from './FoundPassages.svelte';
  import PortfolioLink from './PortfolioLink.svelte';
  import QuestionChips from './QuestionChips.svelte';
  import { SUGGESTED_QUESTIONS } from './suggested-questions';
  import UsedNotes from './UsedNotes.svelte';

  type Props = {
    exchange: Exchange;
    kicker?: string;
    /** It was already there, so its notes don't slide in. */
    still?: boolean;
    /** The page shows the notes at both sides from 1240px. */
    notesBeside?: boolean;
    /** One of many on the page, so it looks like a message. */
    inThread?: boolean;
    onask: (question: string) => void;
  };

  let { exchange, kicker, still = false, notesBeside = false, inThread = false, onask }: Props = $props();

  const running = $derived(isRunning(exchange));
  const found = $derived(exchange.sources);
  const notes = $derived(notesOf(exchange));
  const notesHeading = $derived(
    exchange.state === 'done' ? 'From these notes' : running ? 'Reading now' : 'Found in',
  );
  /** "these are the notes" */
  const theNotes = $derived(found.length > 1 ? 'these are the notes' : 'this is the note');
  // Small talk, and questions no note covers.
  const hasNoNotes = $derived(exchange.state === 'done' && !exchange.extras);
  const otherQuestions = $derived(
    SUGGESTED_QUESTIONS.filter((question) => question !== exchange.question).slice(0, 3),
  );

  let article: HTMLElement;
  let heading: HTMLHeadingElement;

  /** Puts the keyboard at the question, and brings it into view. */
  export function focus() {
    heading.focus({ preventScroll: true });
    reveal();
  }

  /** Brings the question into view, if it isn't. */
  export function reveal() {
    heading.scrollIntoView({ block: 'nearest' });
  }

  // The answer that came in while it was on screen, unlike one that is brought back.
  let arrivedId = $state<number>();
  $effect.pre(() => {
    if (running) arrivedId = exchange.id;
    else if (arrivedId !== exchange.id) arrivedId = undefined;
  });

  // A button such as Stop goes away while it has the focus. The reader keeps their place.
  let hadFocus = false;
  $effect.pre(() => {
    void [exchange.id, exchange.state];
    hadFocus = article?.contains(document.activeElement) ?? false;
  });
  $effect(() => {
    void [exchange.id, exchange.state];
    if (hadFocus && document.activeElement === document.body) focus();
  });
</script>

{#snippet retry(label: string)}
  <button type="button" class="pill" onclick={() => conversation.retry(exchange)}>{label}</button>
{/snippet}

<article class={{ notesBeside, inThread }} bind:this={article}>
  <div class="main">
    {#if kicker}<p class="kicker">{kicker}</p>{/if}
    <h3 tabindex="-1" bind:this={heading}>{exchange.question}</h3>

    {#if exchange.text}
      <div class="said"><AnswerText text={exchange.text} isWriting={exchange.state === 'writing'} /></div>
    {/if}

    {#if running}
      {#if !exchange.text}
        <p class="say">
          {found.length > 0
            ? `Reading ${numberWord(found.length)} ${found.length > 1 ? 'notes' : 'note'}.`
            : 'Looking through the notes.'}
        </p>
      {/if}
      <div class="bar" aria-hidden="true"><i></i></div>
      {#if exchange.state === 'waiting-long'}
        <p class="say">
          Still {found.length > 0 ? 'writing' : 'looking'}. If you would rather not wait,
          {found.length > 0 ? `${theNotes} it is reading.` : 'you can stop it.'}
        </p>
      {/if}
      {#if exchange.state !== 'waiting'}
        <div class="actions">
          <button type="button" class="pill" onclick={() => conversation.stop()}>Stop</button>
        </div>
      {/if}
    {:else if exchange.state === 'stopped'}
      <p class={exchange.text ? 'aside' : 'say'}>
        {exchange.text ? 'Stopped here, so this answer isn’t saved.' : 'Stopped.'}
        {#if found.length > 0 && !exchange.text}{theNotes.replace('t', 'T')} it was reading.{/if}
      </p>
      <div class="actions">{@render retry('Ask it again')}</div>
    {:else if exchange.state === 'cut-short'}
      <p class="aside">The answer was cut short here, so it isn’t saved.</p>
      <div class="actions">{@render retry('Try again')}</div>
    {:else if exchange.state === 'no-answer'}
      {#if found.some(({ quote }) => quote)}
        <p class="say">
          The model didn’t answer. The search still works, so here is what it found for your question.
        </p>
        <FoundPassages notes={exchange.sources} />
      {:else}
        <p class="say">The model didn’t answer. Try again in a minute.</p>
      {/if}
      <div class="actions">{@render retry('Try again')}</div>
    {:else if exchange.state === 'search-down'}
      <p class="say">The search isn’t working right now, so there is no answer. Try again in a minute.</p>
      <div class="actions">{@render retry('Try again')}</div>
    {:else if exchange.state === 'unreachable'}
      <p class="say">Your question didn’t reach the site. Check your connection and try again.</p>
      <div class="actions">{@render retry('Try again')}</div>
    {/if}

    {#if exchange.state === 'done'}
      {#key exchange.id}<AnswerComponent {exchange} isNew={arrivedId === exchange.id} />{/key}
      {#if exchange.extras?.portfolio}<PortfolioLink link={exchange.extras.portfolio} />{/if}
    {/if}

    {#if hasNoNotes}
      <div class="more"><QuestionChips questions={otherQuestions} {onask} /></div>
      <div class="actions"><a class="pill" href="/notes">See all notes</a></div>
    {/if}
  </div>

  {#if notes.length > 0}
    <div class="notes">
      {#key exchange.id}<UsedNotes heading={notesHeading} {notes} still={still && arrivedId !== exchange.id} />{/key}
    </div>
  {/if}

  {#if exchange.extras?.suggestions.length}
    <div class="next">
      <p>Ask next</p>
      <QuestionChips questions={exchange.extras.suggestions} {onask} />
    </div>
  {/if}
</article>

<style>
  article {
    padding-top: 34px;
  }

  .kicker {
    margin: 0 0 6px;
    color: var(--on-soft);
    font-size: 15px;
  }

  h3 {
    margin: 0;
    font: 600 30px/1.18 var(--site);
    letter-spacing: -0.018em;
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }

  /* It gets the focus so that reading can go on from there. It isn't a control. */
  h3:focus {
    outline: none;
  }

  .inThread {
    padding-top: 14px;
  }

  .inThread h3 {
    width: fit-content;
    max-width: min(100%, 30em);
    margin: 0 0 20px auto;
    padding: 13px 18px 14px;
    background: var(--on);
    color: var(--chat);
    font-size: 20px;
    line-height: 1.3;
    letter-spacing: -0.005em;
  }

  .say {
    max-width: 36em;
    margin: 12px 0 0;
    font-size: 19px;
    line-height: 1.52;
    text-wrap: pretty;
  }

  .said {
    margin-top: 12px;
  }

  .aside {
    margin: 12px 0 0;
    color: var(--on-soft);
    font-size: 16px;
  }

  .bar {
    height: 3px;
    margin-top: 20px;
    overflow: hidden;
    background: var(--on-line);
  }

  .bar i {
    display: block;
    width: 34%;
    height: 100%;
    background: var(--on);
    animation: go 1.5s cubic-bezier(0.2, 0.8, 0.2, 1) infinite alternate;
  }

  @keyframes go {
    to {
      transform: translateX(194%);
    }
  }

  /* Also for buttons and links in the answer's component */
  .main :global(.actions) {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 20px;
  }

  .main :global(.pill) {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 16px;
    border: 1px solid var(--on);
    background: none;
    color: var(--on);
    font: 600 16px var(--site);
    text-decoration: none;
    cursor: pointer;
  }

  .main :global(.pill:hover) {
    background: var(--on);
    color: var(--chat);
  }

  .main :global(.pill:focus-visible) {
    outline: 3px solid var(--on);
    outline-offset: 3px;
  }

  .more {
    margin-top: 22px;
  }

  .next {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 12px;
    align-items: center;
    margin-top: 22px;
  }

  .next p {
    margin: 0;
    color: var(--on-soft);
    font-size: 16px;
  }

  @media (max-width: 899px) {
    article {
      padding-top: 28px;
    }

    h3 {
      font-size: 25px;
    }

    .inThread h3 {
      width: auto;
      margin-left: 36px;
      font-size: 18px;
    }

    .say {
      font-size: 18px;
    }
  }

  @container chat (min-width: 920px) {
    /* The notes keep their side of the pane, whether or not there are any */
    article {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 90px;
      grid-template-rows: auto 1fr;
      column-gap: 60px;
    }

    .main,
    .next {
      grid-column: 1;
    }

    .next {
      align-self: start;
    }

    .notes {
      grid-row: 1 / span 2;
      grid-column: 2;
    }

    .inThread .notes {
      margin-top: -14px;
    }
  }

  @media (min-width: 1240px) {
    .notesBeside {
      display: block;
      padding-top: 30px;
    }

    .notesBeside .notes {
      display: none;
    }

    /* The answer's component has this much room, not the whole pane */
    .notesBeside .main {
      container: chat / inline-size;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .bar i {
      width: 100%;
      opacity: 0.6;
      animation: none;
    }
  }
</style>
