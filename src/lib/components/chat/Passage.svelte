<script lang="ts">
  // One quote that answers the question. It can be opened up to show what is around it in the note.
  import { tick } from 'svelte';
  import NotePane from '$lib/components/NotePane.svelte';
  import type { AnswerComponent } from '$lib/utils/chat-components';
  import { placeInNote, sectionName } from '$lib/utils/chat-format';
  import Quote from './Quote.svelte';

  type Props = Omit<Extract<AnswerComponent, { use: 'passage' }>, 'use'> & {
    isOpen: boolean;
    ontoggle: (isOpen: boolean) => void;
  };

  let { note, quote, before, after, isOpen, ontoggle }: Props = $props();

  let button = $state<HTMLButtonElement>();

  async function toggle() {
    ontoggle(!isOpen);
    await tick();
    // Closing a long passage would otherwise leave the reader far below it
    if (!isOpen) button?.scrollIntoView({ block: 'nearest' });
  }
</script>

{#snippet around(paragraphs: string[])}
  {#if isOpen}
    {#each paragraphs as paragraph}<p class="around">{paragraph}</p>{/each}
  {/if}
{/snippet}

<div class="passage">
  <NotePane category={note.category} class="quoted">
    {@render around(before)}
    <Quote text={quote.text} />
    {@render around(after)}
    <p class="from"><a href="/notes/{note.slug}">{note.title}</a>, in “{sectionName(quote.section)}”</p>
    <div class="actions">
      <a class="pill" href={placeInNote(note.slug, quote.section)}>Read it in place</a>
      {#if before.length + after.length > 0}
        <button type="button" class="pill" aria-expanded={isOpen} onclick={toggle} bind:this={button}>
          {isOpen ? 'Just the quote' : 'Show what’s around it'}
        </button>
      {/if}
    </div>
  </NotePane>
</div>

<style>
  .passage > :global(.quoted) {
    --quote: 27px/1.3;
    --quote-spacing: -0.008em;
    --quote-weight: 500;
    padding: 22px 24px 20px;
  }

  p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .around {
    margin-bottom: 12px;
    font: 400 17px/1.55 var(--his);
  }

  :global(blockquote) ~ .around {
    margin: 12px 0 0;
  }

  .from {
    margin-top: 14px;
    font-size: 15px;
    line-height: 1.35;
  }

  .from a {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  .from a:hover {
    text-decoration-thickness: 2px;
  }

  .from a:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 2px;
  }
</style>
