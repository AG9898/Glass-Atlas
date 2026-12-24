<script lang="ts">
  // A note's own large pane, with up to three of the notes it links with hanging over its lower edge.
  // Each overlap holds the author's linking words.
  import NotePane from '$lib/components/NotePane.svelte';
  import { categoryLabel } from '$lib/utils/note-taxonomy';
  import { dateInWords } from '$lib/utils/note-text';
  import { ABOUT_AUTHOR_ID, AUTHOR } from '$lib/utils/site';
  import type { Snippet } from 'svelte';

  type Props = {
    note: {
      title: string;
      takeaway: string | null;
      category: string | null;
      publishedAt: string | null;
      minutes: number;
      series?: string | null;
    };
    /** The notes it links with. The page lists the rest elsewhere. */
    linked: { slug: string; title: string; category: string | null; words: string }[];
    tag: 'h1' | 'h3';
    id?: string;
    /** Where the title goes to, when this isn't the note's own page. */
    href?: string;
    /** Goes under the facts. */
    children?: Snippet;
  };

  let { note, linked, tag, id, href, children }: Props = $props();

  const LONG_TITLE = 70; // characters; a longer one is set smaller
  const MAX_HANGING = 3;
</script>

<header class={{ hero: true, alone: linked.length === 0 }}>
  <NotePane category={note.category} class="lead">
    <div class="lead-text">
      <svelte:element this={tag} {id} class={['title', { long: note.title.length > LONG_TITLE }]}
        >{#if href}<a {href}>{note.title}</a>{:else}{note.title}{/if}</svelte:element
      >
      {#if note.takeaway}<p class="take">{note.takeaway}</p>{/if}
      <p class="facts">
        <!-- Home, where the title is a link, has said it already -->
        {#if !href}<a href="/#{ABOUT_AUTHOR_ID}" rel="author">By {AUTHOR.name}</a>{/if}
        {#if note.publishedAt}
          <time datetime={note.publishedAt}>{dateInWords(note.publishedAt)}</time>
        {:else}
          <span>{dateInWords(null)}</span>
        {/if}
        <span>{note.minutes} minute read</span>
        {#if note.category}
          <a href="/notes?topic={note.category}">{categoryLabel(note.category)}</a>
        {/if}
        {#if note.series}<span>Part of {note.series}</span>{/if}
      </p>
      {@render children?.()}
    </div>
  </NotePane>
  {#if linked.length > 0}
    <ul class="hang" aria-label="Linked notes">
      {#each linked.slice(0, MAX_HANGING) as { slug, title, category, words } (slug)}
        <NotePane tag="li" {category} class="hung">
          <!-- Without words of the author's, `words` is the title, which is right below -->
          <p class="words">{words === title ? '' : words}</p>
          <a href="/notes/{slug}">{title}</a>
        </NotePane>
      {/each}
    </ul>
  {/if}
</header>

<style>
  /* Three shared rows: the note's text, the overlaps, and what sticks out below. The panes span them,
     so an overlap is always exactly as tall as the words in it. */
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto auto;
  }

  .hero :global(.lead) {
    grid-area: 1 / 1 / 3 / 2;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: subgrid;
  }

  .lead-text {
    padding: 44px 64px 38px 48px;
  }

  .title {
    margin: 0;
    font-size: clamp(40px, 5vw, 74px);
    line-height: 1.02;
    letter-spacing: -0.025em;
    overflow-wrap: break-word;
  }

  .title.long {
    font-size: clamp(30px, 3.6vw, 50px);
    line-height: 1.08;
  }

  .title a,
  .hang a {
    color: inherit;
    text-decoration: none;
  }

  .title a:hover,
  .hang a:hover {
    text-decoration: underline;
  }

  .take {
    max-width: 34em;
    margin: 18px 0 0;
    font: 400 22px/1.42 var(--his);
    overflow-wrap: break-word;
    text-wrap: pretty;
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 20px;
    margin: 18px 0 0;
    font-size: 16px;
  }

  .facts a {
    color: inherit;
    text-decoration: underline;
  }

  .hang {
    grid-area: 2 / 1 / 4 / 2;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-template-rows: subgrid;
    column-gap: 20px;
    margin: 0 48px;
    padding: 0;
    list-style: none;
  }

  .hang :global(.hung) {
    grid-row: 1 / 3;
    display: grid;
    grid-template-rows: subgrid;
    overflow-wrap: break-word;
  }

  .words {
    display: flex;
    align-items: center;
    min-height: 90px;
    margin: 0;
    padding: 10px 16px;
    font: italic 500 17px/1.22 var(--his);
  }

  .words,
  .hang a {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .hang a {
    padding: 14px 16px 20px;
    font: 700 20px/1.16 var(--his);
  }

  /* On a phone the linked notes sit inside the note's pane and stick out on the right */
  @media (max-width: 899px) {
    .hero {
      grid-template-rows: auto auto 22px;
    }

    .hero :global(.lead) {
      grid-row: 1 / 4;
      margin-right: 28px;
    }

    .hero.alone :global(.lead) {
      margin-right: 0;
    }

    .lead-text {
      padding: 26px 20px 30px;
    }

    .hero.alone .lead-text {
      padding-bottom: 8px;
    }

    .take {
      margin-top: 14px;
      font-size: 19px;
    }

    .hang {
      grid-row: 2;
      grid-template: none;
      row-gap: 8px;
      margin: 0 0 0 40px;
    }

    .hang :global(.hung) {
      grid-row: auto;
      display: flex;
      flex-direction: column;
    }

    .hang a {
      padding: 11px 44px 0 14px;
      font-size: 18px;
    }

    .words {
      order: 1;
      min-height: 0;
      padding: 2px 44px 12px 14px;
      font-size: 16px;
    }

    .words:empty {
      padding-top: 0;
    }
  }
</style>
