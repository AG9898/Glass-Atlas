<script lang="ts">
  // What two notes say about the same points. The points sit where the two panes overlap, and
  // choosing one shows a quote from each note. Every quote is laid out, the others only hidden, so
  // the panes are as tall as the longest needs and choosing never moves the page.
  import NotePane from '$lib/components/NotePane.svelte';
  import { moveWithArrows } from '$lib/utils/arrow-keys';
  import type { AnswerComponent } from '$lib/utils/chat-components';
  import NoteTitle from './NoteTitle.svelte';
  import Quote from './Quote.svelte';
  import SectionLink from './SectionLink.svelte';

  type Props = Pick<Extract<AnswerComponent, { use: 'compare' }>, 'notes' | 'points'> & {
    /** Which point is shown. */
    choice: number;
    onchoose: (choice: number) => void;
  };

  let { notes, points, choice, onchoose }: Props = $props();
</script>

{#snippet side(at: 0 | 1)}
  <NotePane category={notes[at].category} class="side side-{at}">
    <div class={['content', { second: at === 1 }]}>
      <NoteTitle note={notes[at]} />
      <div class="quotes">
        {#each points as { quotes }, i}
          <div class={{ off: i !== choice }}>
            <Quote text={quotes[at].text} />
            <p><SectionLink note={notes[at]} section={quotes[at].section} /></p>
          </div>
        {/each}
      </div>
    </div>
  </NotePane>
{/snippet}

<div class="compare">
  {@render side(0)}
  {#if points.length > 1}
    <div class="points" role="group" aria-label="What to compare">
      {#each points as { about }, i}
        <button
          type="button"
          aria-pressed={i === choice}
          data-about={about}
          onclick={() => onchoose(i)}
          onkeydown={moveWithArrows}
        >
          <span>{about}</span>
        </button>
      {/each}
    </div>
  {:else}
    <p class="points only">{points[0].about}</p>
  {/if}
  {@render side(1)}
</div>

<style>
  /* Three rows: a note, the overlap, and the other note. Each pane covers the overlap as well. */
  .compare {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }

  .compare > :global(.side) {
    display: grid;
    grid-column: 1;
    grid-template-rows: subgrid;
    grid-template-columns: minmax(0, 1fr);
  }

  .compare > :global(.side-0) {
    grid-row: 1 / span 2;
  }

  .compare > :global(.side-1) {
    grid-row: 2 / span 2;
  }

  .content {
    display: flex;
    flex-direction: column;
    padding: 16px 18px;
  }

  .second {
    grid-row: 2;
  }

  .quotes {
    --quote: 20px/1.38;
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1fr);
    margin-top: 14px;
  }

  .quotes > div {
    display: flex;
    grid-area: 1 / 1;
    flex-direction: column;
  }

  .off {
    visibility: hidden;
  }

  .quotes p {
    margin: auto 0 0;
    padding-top: 14px;
    font-size: 15px;
    line-height: 1.35;
  }

  .points {
    position: relative;
    z-index: 1;
    display: flex;
    grid-row: 2;
    grid-column: 1;
    flex-direction: column;
    gap: 4px;
    justify-content: center;
    margin: 0;
    padding: 3px 14px;
  }

  button {
    display: grid;
    align-items: center;
    min-width: 0;
    min-height: 44px;
    padding: 4px 8px;
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
  }

  button,
  .only {
    font: 500 16px/1.2 var(--site);
    text-align: center;
    overflow-wrap: anywhere;
  }

  .only {
    padding-block: 14px;
  }

  /* The chosen one is bolder. This keeps the room for that, or its words could take another line. */
  button span,
  button::after {
    grid-area: 1 / 1;
    min-width: 0;
  }

  button::after {
    content: attr(data-about);
    font-weight: 600;
    visibility: hidden;
  }

  button:hover {
    text-decoration: underline;
  }

  button[aria-pressed='true'] {
    background: var(--on);
    color: var(--chat);
    font-weight: 600;
  }

  button:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 3px;
  }

  /* The queries follow the space inside the pane, which has the used notes at its side from 920px on.
     From 440px of space, the points sit next to each other. */
  @container chat (min-width: 532px) {
    .points {
      flex-direction: row;
      align-items: center;
      min-height: 60px;
    }

    button {
      flex: 1;
    }
  }

  /* From 620px, so do the notes */
  @container chat ((min-width: 712px) and (max-width: 919.98px)) or (min-width: 1086px) {
    .compare {
      grid-template-columns: minmax(0, 1fr) 156px minmax(0, 1fr);
      min-height: 292px;
    }

    .compare > :global(.side) {
      grid-row: 1;
      grid-template-rows: none;
      grid-template-columns: subgrid;
    }

    .compare > :global(.side-0) {
      grid-column: 1 / span 2;
    }

    .compare > :global(.side-1) {
      grid-column: 2 / span 2;
    }

    .second {
      grid-row: 1;
      grid-column: 2;
    }

    .content {
      padding: 18px;
    }

    .points {
      grid-row: 1;
      grid-column: 2;
      flex-direction: column;
      gap: 6px;
      align-items: stretch;
      padding: 8px;
    }

    button {
      flex: none;
    }
  }
</style>
