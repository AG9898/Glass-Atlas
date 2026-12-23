<script lang="ts" generics="T extends { slug: string; category: string | null }">
  // Notes in a column. Two neighbours that link overlap, with the author's linking words in the
  // overlap; two that don't never touch. What a pane says comes from the caller, through `pane`.
  import type { Snippet } from 'svelte';
  import type { ClassValue } from 'svelte/elements';
  import NotePane from './NotePane.svelte';

  type Props = {
    // ESLint doesn't know `generics`
    // eslint-disable-next-line no-undef
    notes: T[];
    /** Links between any published notes. */
    connections: { sourceSlug: string; targetSlug: string; words: string }[];
    label: string;
    // eslint-disable-next-line no-undef
    paneClass?: (note: T) => ClassValue;
    // eslint-disable-next-line no-undef
    pane: Snippet<[note: T, index: number]>;
  };

  let { notes, connections, label, paneClass, pane }: Props = $props();

  /** The words between each note and the one above it, or undefined when the two don't link. */
  const words = $derived(
    notes.map(({ slug }, i) => {
      const above = notes[i - 1]?.slug;
      return connections.find(
        ({ sourceSlug, targetSlug }) =>
          (sourceSlug === above && targetSlug === slug) || (sourceSlug === slug && targetSlug === above),
      )?.words;
    }),
  );
</script>

<ul aria-label={label}>
  {#each notes as note, i (note.slug)}
    <NotePane
      tag="li"
      category={note.category}
      class={[{ apart: i > 0 && !words[i] }, paneClass?.(note)]}
      style="--i:{i};--rows:{words[i + 1] ? 3 : 2}"
    >
      {#if words[i]}<p>{words[i]}</p>{/if}
      <div>{@render pane(note, i)}</div>
    </NotePane>
  {/each}
</ul>

<style>
  /* The rows are: overlap, note, overlap, note. A pane covers the overlap on either side of it, so an
     overlap is always as tall as its words. The caller sets the sizes. */
  ul {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  ul > :global(li) {
    display: grid;
    grid-row: calc(var(--i) * 2 + 1) / span var(--rows);
    grid-column: 1; /* or panes that share a row would sit side by side */
    grid-template-rows: subgrid;
    grid-template-columns: minmax(0, 1fr);
  }

  ul > :global(.apart) {
    margin-top: var(--apart, 18px);
  }

  p {
    display: flex;
    grid-row: 1;
    align-items: center;
    min-height: var(--overlap, 58px);
    margin: 0;
    padding: var(--words-padding, 6px 20px);
    font: italic 500 var(--words-size, 17px) / 1.2 var(--his);
    overflow-wrap: anywhere;
  }

  div {
    grid-row: 2;
    min-width: 0;
  }
</style>
