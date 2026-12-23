<script lang="ts">
  // The notes behind an answer, as panes of glass that start inside the chat and stick out past its
  // edge: the part inside names the section, the part outside names the note. ChatPane sets how far
  // they stick out (`--out`).
  import NotePane from '$lib/components/NotePane.svelte';
  import type { AnswerNote, AnswerSection } from '$lib/utils/chat-components';
  import { placeInNote, sectionName } from '$lib/utils/chat-format';

  type Props = {
    heading: string;
    notes: (AnswerNote & { section: AnswerSection })[];
  };

  let { heading, notes }: Props = $props();

  const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' });
  const describeDate = (publishedAt: string | null) => {
    const date = new Date(publishedAt ?? NaN);
    return Number.isNaN(date.getTime()) ? 'No date recorded' : dateFormat.format(date);
  };
</script>

<div class="used">
  <p>{heading}</p>
  <ul class={{ many: notes.length > 5 }}>
    {#each notes as { slug, title, category, publishedAt, section }, i (slug)}
      <li style:--i={i}>
        <NotePane {category} class="glass">
          <a class="out" href="/notes/{slug}">{title}<span>{describeDate(publishedAt)}</span></a>
          <a class="in" href={placeInNote(slug, section)}>{sectionName(section)}</a>
        </NotePane>
      </li>
    {/each}
  </ul>
</div>

<style>
  p {
    margin: 28px 0 0;
    color: var(--on-soft);
    font-size: 15px;
  }

  ul {
    margin: 12px calc(-1 * (var(--pad) + var(--out))) 0 28px;
    padding: 0;
    list-style: none;
  }

  li {
    margin-top: 10px;
    animation: slide 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
    animation-delay: min(var(--i) * 0.06s, 0.18s);
  }

  li > :global(.glass) {
    display: flex;
    flex-direction: column;
  }

  a {
    display: block;
    color: var(--on);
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
    padding: 12px calc(var(--out) + 16px) 0 16px;
    font: 700 18px/1.2 var(--his);
  }

  .out span {
    display: none;
  }

  .in {
    padding: 3px calc(var(--out) + 16px) 13px 16px;
    font-size: 15px;
    line-height: 1.35;
  }

  @keyframes slide {
    from {
      clip-path: inset(0 0 0 100%);
    }
    to {
      clip-path: inset(0);
    }
  }

  /* Beside the text, with room outside the chat for the title */
  @container chat (min-width: 920px) {
    p {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }

    ul {
      margin: 0 calc(-1 * (var(--pad) + var(--out))) 0 0;
    }

    li {
      margin: 0 0 14px;
    }

    li > :global(.glass) {
      flex-direction: row;
      min-height: 96px;
    }

    .out {
      order: 2;
      flex: 1;
      padding: 12px 16px 14px 18px;
      color: var(--ink);
    }

    .out span {
      display: block;
      margin-top: 6px;
      font: 400 15px/1.3 var(--site);
    }

    .in {
      flex: none;
      box-sizing: border-box;
      width: 130px;
      padding: 13px 12px;
      font-size: 14.5px;
    }

    .many li {
      margin-bottom: 8px;
    }

    .many li > :global(.glass) {
      min-height: 0;
    }

    .many a {
      padding-top: 9px;
      padding-bottom: 10px;
    }

    .many .out {
      font-size: 16px;
    }

    .many .out span {
      margin-top: 2px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    li {
      animation: none;
    }
  }
</style>
