<script lang="ts">
  // What the search found, in the notes' own words, for when the model gives no answer.
  import NotePane from '$lib/components/NotePane.svelte';
  import type { FoundNote } from '$lib/utils/chat-components';
  import { placeInNote } from '$lib/utils/chat-format';

  let { notes }: { notes: FoundNote[] } = $props();
</script>

<ul>
  {#each notes as { slug, title, category, quote } (slug)}
    {#if quote}
      <li>
        <NotePane {category} class="passage">
          <blockquote>{quote.text}</blockquote>
          <p><a href={placeInNote(slug, quote.section)}>{title}</a></p>
        </NotePane>
      </li>
    {/if}
  {/each}
</ul>

<style>
  ul {
    display: grid;
    gap: 10px;
    max-width: 44em;
    margin: 22px 0 0;
    padding: 0;
    list-style: none;
  }

  li > :global(.passage) {
    padding: 16px 18px;
  }

  blockquote {
    margin: 0;
    font: 400 18px/1.45 var(--his);
    overflow-wrap: break-word;
  }

  p {
    margin: 8px 0 0;
    font-size: 15px;
  }

  a {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  a:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: 2px;
  }
</style>
