<script lang="ts">
  // The latest notes in a column on each side of the home page's chat. The ones an answer used slide
  // into the chat, and the part inside names the section. ChatPane gives this its place and `--reach`,
  // how far they go in; the page sets `--side`, how wide a column is, and `--gap`.
  import type { AnswerNote, UsedNote } from '$lib/utils/chat-components';
  import { placeInNote, sectionName } from '$lib/utils/chat-format';
  import { chain, withUsedNotes } from '$lib/utils/note-panes';
  import { dateInWords, latestDateInWords } from '$lib/utils/note-text';
  import LinkedPanes from './LinkedPanes.svelte';

  type Props = {
    /** Newest first. */
    latest: AnswerNote[];
    connections: { sourceSlug: string; targetSlug: string; words: string }[];
    /** The notes of the answer that is shown. Older ones take the place of notes it didn't use. */
    used: UsedNote[];
    /** Lets the columns be seen at rest before the notes slide in. */
    isExample: boolean;
  };

  let { latest, connections, used, isExample }: Props = $props();

  const notes = $derived(withUsedNotes<AnswerNote>(latest, used));
  const onLeft = $derived(notes.length > 1 ? Math.floor(notes.length / 2) : notes.length);
  const inOrder = $derived(
    chain(
      notes.map(({ slug }) => slug),
      connections,
      onLeft,
    ).flatMap((slug) => notes.find((note) => note.slug === slug) ?? []),
  );
  const usedAs = (slug: string) => used.find((note) => note.slug === slug);
</script>

{#snippet column(side: 'left' | 'right', label: string, notes: AnswerNote[])}
  <div class={['column', side]} style:--wait={isExample ? '400ms' : null}>
    <LinkedPanes {notes} {connections} {label} paneClass={({ slug }) => ['side-pane', { used: usedAs(slug) }]}>
      {#snippet pane({ slug, title, publishedAt })}
        {@const use = usedAs(slug)}
        <div class="parts">
          <a class="out" href="/notes/{slug}">
            {title}
            <span>{slug === latest[0]?.slug ? latestDateInWords(publishedAt) : dateInWords(publishedAt)}</span>
          </a>
          {#if use}
            <a class="in" href={placeInNote(slug, use.section)}
              ><span>In this answer: </span>{sectionName(use.section)}</a
            >
          {/if}
        </div>
      {/snippet}
    </LinkedPanes>
    {#if side === 'left' && latest.length > 1}
      <p>Two notes overlap when one links to the other. An answer overlaps the notes it used.</p>
    {/if}
  </div>
{/snippet}

{#if inOrder.length > 0}{@render column('left', 'Notes', inOrder.slice(0, onLeft))}{/if}
{#if inOrder.length > onLeft}{@render column('right', 'More notes', inOrder.slice(onLeft))}{/if}

<style>
  .column {
    display: none;
  }

  @media (min-width: 1240px) {
    .column {
      --overlap: 50px;
      --apart: 22px;
      --words-size: 15px;
      display: block;
      grid-row: 1;
      width: calc(var(--side) + var(--gap) + var(--reach));
      margin-top: 18px;
      color: var(--ink);
    }

    .left {
      --words-padding: 4px calc(var(--gap) + var(--reach) + 12px) 4px 16px;
      grid-column: 1;
      margin-left: calc(-1 * (var(--pad) + var(--gap) + var(--side)));
    }

    .right {
      --words-padding: 4px 12px 4px calc(var(--reach) + var(--gap) + 16px);
      grid-column: 3;
      justify-self: end;
      margin-right: calc(-1 * (var(--pad) + var(--gap) + var(--side)));
    }

    /* Every pane is wide enough to reach into the chat, and cut off at the column until it is used */
    .left :global(.side-pane) {
      --rest: inset(0 calc(var(--reach) + var(--gap)) 0 0);
    }

    .right :global(.side-pane) {
      --rest: inset(0 0 0 calc(var(--reach) + var(--gap)));
    }

    .column :global(.side-pane) {
      clip-path: var(--rest);
      transition: clip-path 0.55s cubic-bezier(0.2, 0.8, 0.2, 1);
    }

    .column :global(.side-pane.used) {
      clip-path: inset(0);
      transition-delay: var(--wait, 0s);
    }

    /* For a note that wasn't in the column before */
    @starting-style {
      .column :global(.side-pane.used) {
        clip-path: var(--rest);
      }
    }
  }

  .parts {
    display: flex;
    gap: var(--gap);
    min-height: 92px;
  }

  .right .parts {
    flex-direction: row-reverse;
  }

  a {
    min-width: 0;
    text-decoration: none;
    overflow-wrap: anywhere;
  }

  a:hover {
    text-decoration: underline;
  }

  a:focus-visible {
    outline: 3px solid currentColor;
    outline-offset: -3px;
  }

  .out {
    flex: none;
    width: var(--side);
    padding: 12px 14px 16px 16px;
    color: var(--ink);
    font: 700 19px/1.16 var(--his);
    letter-spacing: -0.005em;
  }

  .out span {
    display: block;
    margin-top: 6px;
    font: 400 15px/1.3 var(--site);
    letter-spacing: 0;
  }

  .in {
    position: relative;
    flex: none;
    width: var(--reach);
    padding: 13px 10px 16px 12px;
    color: var(--on);
    font-size: 14.5px;
    line-height: 1.28;
  }

  .in span {
    position: absolute;
    clip-path: inset(50%);
  }

  p {
    width: var(--side);
    margin: 20px 0 0;
    color: var(--soft);
    font-size: 15px;
    line-height: 1.42;
  }

  @media (prefers-reduced-motion: reduce) {
    .column :global(.side-pane) {
      transition: none;
    }
  }
</style>
