<script lang="ts">
  // Goes to the place in a note that a quote is from. It says the section's name, unless it is given
  // other words.
  import type { Snippet } from 'svelte';
  import type { AnswerNote, AnswerSection } from '$lib/utils/chat-components';
  import { placeInNote, sectionName } from '$lib/utils/chat-format';

  type Props = { note: AnswerNote; section: AnswerSection; children?: Snippet };

  let { note, section, children }: Props = $props();
</script>

<a href={placeInNote(note.slug, section)}>
  {#if children}{@render children()}{:else}{sectionName(section)}{/if}
</a>

<style>
  a {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 0.2em;
    overflow-wrap: anywhere;
  }

  a:hover {
    text-decoration-thickness: 2px;
  }

  a:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 2px;
  }
</style>
