<script lang="ts">
  // One question and whatever came back, in any of its states (docs/styleguide.md section 4.3). While
  // the text arrives it flows in evenly, and what belongs under it waits for its end.
  import { onDestroy, untrack } from 'svelte';
  import { cutAnswer, readWords } from '$lib/utils/answer-words';
  import { numberWord } from '$lib/utils/note-text';
  import { AnswerFlow } from './answer-flow';
  import { readAnswer } from './answer-parser.svelte';
  import AnswerComponent from './AnswerComponent.svelte';
  import AnswerText from './AnswerText.svelte';
  import { conversation, isRunning, notesOf, type Exchange } from './conversation.svelte';
  import { followEnd } from './follow-end';
  import FoundPassages from './FoundPassages.svelte';
  import PortfolioLink from './PortfolioLink.svelte';
  import QuestionChips from './QuestionChips.svelte';
  import { SUGGESTED_QUESTIONS } from './suggested-questions';
  import UsedNotes from './UsedNotes.svelte';
  import WaitingPanes from './WaitingPanes.svelte';

  /** Newer than this when it first shows, a question was sent here and now. */
  const FRESH_MS = 500;
  /** Without a new word for this long, the panes show that more is coming. */
  const PAUSE_MS = 800;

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

  const nodes = $derived(readAnswer(exchange));
  const words = $derived(readWords(nodes));
  const shownNodes = $derived(cutAnswer(nodes, exchange.shown));
  const hasWords = $derived(shownNodes.length > 0);

  const running = $derived(isRunning(exchange));
  /** Its last word is on screen, so nothing pushes down what comes under it. */
  const settled = $derived(!running && (exchange.state === 'stopped' || (exchange.shown ?? Infinity) >= words.length));
  const isNewestId = (id: number) => conversation.exchanges[conversation.exchanges.length - 1]?.id === id;
  const flow = new AnswerFlow();
  $effect.pre(() => {
    void [exchange.state, words, settled];
    const isNewest = isNewestId(exchange.id);
    untrack(() => flow.update(exchange, words, isNewest));
  });
  onDestroy(() => flow.end());

  const done = $derived(settled && exchange.state === 'done');
  const found = $derived(exchange.sources);
  const notes = $derived(notesOf(settled ? exchange : { ...exchange, extras: null }));
  const notesHeading = $derived(
    done ? 'From these notes' : settled ? 'Found in' : 'Reading now',
  );
  /** "these are the notes" */
  const theNotes = $derived(found.length > 1 ? 'these are the notes' : 'this is the note');
  // Small talk, and questions no note covers.
  const hasNoNotes = $derived(done && !exchange.extras);
  const otherQuestions = $derived(
    SUGGESTED_QUESTIONS.filter((question) => question !== exchange.question).slice(0, 3),
  );

  let article: HTMLElement;
  let heading = $state<HTMLHeadingElement>();
  let said = $state<HTMLElement>();

  /** Puts the keyboard at the question, and brings it into view. */
  export function focus() {
    heading?.focus({ preventScroll: true });
    reveal();
  }

  /** Brings the question into view, if it isn't. */
  export function reveal() {
    heading?.scrollIntoView({ block: 'nearest' });
  }

  // The answer that came in while it was on screen, unlike one that is brought back.
  let arrivedId = $state<number>();
  $effect.pre(() => {
    if (running) arrivedId = exchange.id;
    else if (arrivedId !== exchange.id) arrivedId = undefined;
  });

  /** It has only just been sent. */
  const isFresh = $derived.by(() => {
    void exchange.id;
    return untrack(() => Date.now() - (exchange.askedAt ?? 0) < FRESH_MS);
  });

  $effect(() => {
    const { id } = exchange;
    if (!said || settled || arrivedId !== id) return;
    return followEnd(said, { fromStart: untrack(() => isFresh), isCurrent: () => isNewestId(id) });
  });

  // Code has the only font without a fallback of the same width, so it is fetched before a word needs it.
  $effect(() => {
    if (running) document.fonts.load('1em "Commit Mono"').catch(() => {});
  });

  // The text takes the place of the words about waiting. If those were taller, their room stays for as
  // long as it arrives, or what is under it would jump up.
  let waitingHeight = $state(0);

  // The model can stop to think halfway, or be writing the answer's component.
  let isPausing = $state(false);
  $effect(() => {
    void [exchange.text, exchange.shown];
    isPausing = false;
    if (!running || !hasWords) return;
    const timer = setTimeout(() => (isPausing = true), PAUSE_MS);
    return () => clearTimeout(timer);
  });

  // A button such as Try again goes away while it has the focus. The reader keeps their place.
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
    {#key exchange.id}<h3 tabindex="-1" class={{ isFresh }} bind:this={heading}>{exchange.question}</h3>{/key}

    {#if hasWords || running}
      <div class="said" style:min-height={settled ? null : `${waitingHeight}px`} bind:this={said}>
        {#if hasWords}
          <AnswerText nodes={shownNodes} isLive={arrivedId === exchange.id} />
          {#if isPausing}<div class="pause"><WaitingPanes /></div>{/if}
        {:else}
          <div bind:offsetHeight={waitingHeight}>
            <p class="say waiting">
              <WaitingPanes />
              {found.length > 0
                ? `Reading ${numberWord(found.length)} ${found.length > 1 ? 'notes' : 'note'}.`
                : 'Looking through the notes.'}
            </p>
            {#if exchange.state === 'waiting-long'}
              <p class="say">
                Still {found.length > 0 ? 'writing' : 'looking'}. If you would rather not wait,
                {found.length > 0 ? `${theNotes} it is reading.` : 'you can stop it.'}
              </p>
            {/if}
          </div>
        {/if}
      </div>
    {/if}

    {#if !settled}
      <!-- What comes under the text waits for its end -->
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

    {#if done}
      {#key exchange.id}<AnswerComponent {exchange} isNew={arrivedId === exchange.id} />{/key}
      {#if exchange.extras?.links?.length}
        <div class="actions">
          {#each exchange.extras.links as { label, url } (url)}<a class="pill" href={url}>{label}</a>{/each}
        </div>
      {/if}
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

  {#if done && exchange.extras?.suggestions.length}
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

  /* It comes from the question box: above it here, and below it on Ask */
  .isFresh {
    --from: -10px;
    animation: arrive var(--move) backwards;
  }

  .inThread .isFresh {
    --from: 14px;
  }

  @keyframes arrive {
    from {
      transform: translateY(var(--from));
    }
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
    position: relative;
    margin-top: 12px;
    scroll-margin-bottom: 36px;
  }

  .said .say:first-child {
    margin-top: 0;
  }

  .waiting {
    display: flex;
    gap: 12px;
    align-items: center;
  }

  /* In the room under the text, so it moves nothing */
  .pause {
    position: absolute;
    top: calc(100% + 6px);
    line-height: 0;
  }

  .aside {
    margin: 12px 0 0;
    color: var(--on-soft);
    font-size: 16px;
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
    .isFresh {
      animation-duration: 0s;
    }
  }
</style>
