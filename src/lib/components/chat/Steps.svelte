<script lang="ts">
  // A numbered list from a note, one step at a time.
  import NotePane from '$lib/components/NotePane.svelte';
  import { moveWithArrows } from '$lib/utils/arrow-keys';
  import type { AnswerComponent } from '$lib/utils/chat-components';
  import { topicTint } from '$lib/utils/note-panes';
  import { conversation } from './conversation.svelte';
  import OneAtATime from './OneAtATime.svelte';

  type Props = Pick<Extract<AnswerComponent, { use: 'steps' }>, 'note' | 'parts'> & {
    /** Which step is shown. */
    choice: number;
    onchoose: (choice: number) => void;
  };

  let { note, parts, choice, onchoose }: Props = $props();

  /** From here on a step is set smaller. All steps of a list are the same size. */
  const LONG_STEP = 90;

  const steps = $derived(
    parts
      .flatMap(({ intro, steps }) => steps.map((text) => ({ intro, text })))
      .map((step, i, { length }) => ({ ...step, place: `Step ${i + 1} of ${length}` })),
  );
  const isLong = $derived(steps.some(({ text }) => text.length > LONG_STEP));

  let nextButton: HTMLButtonElement;

  function go(to: number) {
    if (to === 0) nextButton.focus(); // Back is about to go
    onchoose(to);
    const { place, intro, text } = steps[to];
    conversation.announcement = [`${place}.`, intro, text].filter(Boolean).join(' ');
  }
</script>

<div class="steps" style:--g={topicTint(note.category)}>
  <div class="numbers" role="group" aria-label="Steps">
    {#each steps as { text }, i}
      <button
        type="button"
        class={{ done: i < choice }}
        aria-pressed={i === choice}
        aria-label="Step {i + 1}: {text}"
        onclick={() => onchoose(i)}
        onkeydown={moveWithArrows}
      >
        {i + 1}
      </button>
    {/each}
  </div>
  <NotePane category={note.category} class="step">
    <OneAtATime items={steps} {choice}>
      {#snippet children({ place, intro, text }: (typeof steps)[number])}
        <p>{place}</p>
        {#if intro}<p class="intro">{intro}</p>{/if}
        <p class={['text', { isLong }]}>{text}</p>
      {/snippet}
    </OneAtATime>
    <div class="actions">
      <button
        type="button"
        class="pill next"
        onclick={() => go((choice + 1) % steps.length)}
        bind:this={nextButton}
      >
        {choice < steps.length - 1 ? 'Next' : 'Start over'}
      </button>
      <button type="button" class={['pill', { off: choice === 0 }]} onclick={() => go(choice - 1)}>Back</button>
    </div>
  </NotePane>
</div>

<style>
  /* As many in a row as can still be pressed */
  .numbers {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(44px, 1fr));
    gap: 3px;
  }

  .numbers button {
    height: 44px;
    padding: 0;
    border: 0;
    background: var(--g);
    color: var(--on);
    font: 600 15px var(--site);
    cursor: pointer;
  }

  .numbers button:hover {
    text-decoration: underline;
  }

  .numbers .done {
    box-shadow: inset 0 -5px 0 var(--on);
  }

  .numbers [aria-pressed='true'] {
    background: var(--on);
    color: var(--chat);
  }

  .numbers button:focus-visible {
    z-index: 1;
    outline: 3px solid var(--on);
    outline-offset: 3px;
  }

  .steps > :global(.step) {
    display: flex;
    flex-direction: column;
    min-height: 214px;
    margin-top: 3px;
    padding: 20px 22px;
  }

  p {
    margin: 0;
    font-size: 15px;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .intro {
    margin-top: 10px;
    font: 400 17px/1.4 var(--his);
  }

  .text {
    margin-top: 6px;
    font: 600 30px/1.18 var(--his);
    letter-spacing: -0.012em;
    text-wrap: balance;
  }

  .isLong {
    font-size: 22px;
    line-height: 1.3;
  }

  /* "Start over" fits too, so Back stays where it is */
  .next {
    justify-content: center;
    min-width: 116px;
  }

  .off {
    visibility: hidden;
  }
</style>
