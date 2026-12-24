<script lang="ts">
  // The latest notes in a column on each side of the home page's chat. The ones an answer used slide
  // into the chat, and the part inside names the section. ChatPane gives this its place and `--reach`,
  // how far they go in, and `--wait`; the page sets `--side`, how wide a column is, and `--gap`.
  import { tick } from 'svelte';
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
    /** The answer was already there, so nothing slides in. */
    still: boolean;
  };

  let { latest, connections, used, still }: Props = $props();

  const notes = $derived(withUsedNotes<AnswerNote>(latest, used));
  const onLeft = $derived(notes.length > 1 ? Math.floor(notes.length / 2) : notes.length);
  const inOrder = $derived(
    chain(
      notes.map(({ slug }) => slug),
      connections,
      onLeft,
    ).flatMap((slug) => notes.find((note) => note.slug === slug) ?? []),
  );

  // --- Slide in once ---
  // Below 1240px the columns are hidden, and shown again a pane would repeat its animation.

  let settled = $state.raw<UsedNote[]>([]);
  const columns: Record<string, HTMLElement | undefined> = $state({});

  $effect(() => {
    const answered = used;
    let isStale = false;
    void tick()
      .then(() => {
        const moving = Object.values(columns).flatMap((column) => column?.getAnimations({ subtree: true }) ?? []);
        return Promise.allSettled(moving.map(({ finished }) => finished));
      })
      .then(() => {
        if (!isStale) settled = answered;
      });
    return () => {
      isStale = true;
    };
  });

  const usedAs = (slug: string) => used.find((note) => note.slug === slug);
  const paneClass = ({ slug }: AnswerNote) => [
    'side-pane',
    { used: usedAs(slug), still: still || settled.some((note) => note.slug === slug) },
  ];
</script>

{#snippet column(side: 'left' | 'right', label: string, notes: AnswerNote[])}
  <div class={['column', side]} bind:this={columns[side]}>
    <LinkedPanes {notes} {connections} {label} {paneClass}>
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
      transition: clip-path var(--move);
    }

    /* An animation, because while a page loads Chrome sometimes skips a transition */
    .column :global(.side-pane.used) {
      clip-path: inset(0);
      transition: none;
      animation: slide var(--move) var(--wait, 0s) backwards;
    }

    /* Over at once. `none` would only put it off until the next answer. */
    .column :global(.side-pane.used.still) {
      animation-duration: 0s;
      animation-delay: 0s;
    }
  }

  @keyframes slide {
    from {
      clip-path: var(--rest);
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

    .column :global(.side-pane.used) {
      animation-duration: 0s;
      animation-delay: 0s;
    }
  }
</style>
