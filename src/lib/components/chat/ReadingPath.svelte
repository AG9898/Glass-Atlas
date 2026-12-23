<script lang="ts">
  // Notes to read, in order, each with a reason. Two that link overlap, with the linking words in the
  // overlap. A note can be ticked off, which keeps count of the time left.
  import NotePane from '$lib/components/NotePane.svelte';
  import type { AnswerComponent, AnswerNote } from '$lib/utils/chat-components';
  import { minutesInWords } from '$lib/utils/note-text';
  import { conversation } from './conversation.svelte';
  import NoteTitle from './NoteTitle.svelte';

  let { stops }: Pick<Extract<AnswerComponent, { use: 'path' }>, 'stops'> = $props();

  const timeLeft = $derived.by(() => {
    const unread = stops.filter(({ note }) => !conversation.readMarks.has(note.slug));
    if (unread.length === 0) return 'That is the whole path.';
    const minutes = minutesInWords(unread.reduce((sum, { note }) => sum + note.minutes, 0));
    if (unread.length === stops.length) return `${minutes} in all. Tick a note off once you have read it.`;
    return `${minutes} left. Next: ${unread[0].note.title}.`;
  });

  function mark({ slug }: AnswerNote, isRead: boolean) {
    conversation.readMarks.set(slug, isRead);
    conversation.announcement = timeLeft;
  }
</script>

<ol>
  {#each stops as { note, why, linkWords }, i (note.slug)}
    {@const isLinkedOn = Boolean(stops[i + 1]?.linkWords)}
    <NotePane
      tag="li"
      category={note.category}
      class={i > 0 && !linkWords ? 'apart' : ''}
      style="--i:{i};--rows:{isLinkedOn ? 3 : 2}"
    >
      {#if i > 0 && linkWords}<p class="words">{linkWords}</p>{/if}
      <div class={['stop', { linkedOn: isLinkedOn }]}>
        <!-- The label only makes the box easier to hit -->
        <label>
          <input
            type="checkbox"
            aria-label="I have read {note.title}"
            checked={conversation.readMarks.has(note.slug)}
            onchange={({ currentTarget }) => mark(note, currentTarget.checked)}
          />
        </label>
        <div class="about">
          <div class="head">
            <NoteTitle {note} underlined />
            <span>{minutesInWords(note.minutes)}</span>
          </div>
          <p>{why}</p>
        </div>
      </div>
    </NotePane>
  {/each}
</ol>
<p class="left">{timeLeft}</p>

<style>
  /* The rows are: overlap, note, overlap, note. A pane covers the overlap on either side of it. */
  ol {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  ol > :global(li) {
    display: grid;
    grid-row: calc(var(--i) * 2 + 1) / span var(--rows);
    grid-column: 1; /* or panes that share a row would sit side by side */
    grid-template-rows: subgrid;
    grid-template-columns: minmax(0, 1fr);
  }

  /* Notes that don't link never touch */
  ol > :global(.apart) {
    margin-top: 4px;
  }

  p {
    margin: 0;
  }

  .words {
    display: flex;
    grid-row: 1;
    align-items: center;
    min-height: 34px;
    padding: 3px 12px 3px 70px;
    font: italic 500 15px/1.1 var(--his);
    overflow-wrap: anywhere;
  }

  .stop {
    display: grid;
    grid-row: 2;
    grid-template-columns: 44px minmax(0, 1fr);
    gap: 0 10px;
    padding: 14px 16px 16px;
  }

  .words + .stop {
    padding-top: 10px;
  }

  .linkedOn {
    padding-bottom: 12px;
  }

  label {
    align-self: start;
    padding: 2px 12px 10px 0;
    cursor: pointer;
  }

  input {
    position: relative;
    display: block;
    width: 32px;
    height: 32px;
    margin: 0;
    border: 2px solid var(--on);
    border-radius: 0;
    background: none;
    appearance: none;
    cursor: pointer;
  }

  input:checked {
    background: var(--on);
  }

  input:checked::after {
    content: '';
    position: absolute;
    top: 3px;
    left: 9px;
    width: 7px;
    height: 14px;
    border: solid var(--chat);
    border-width: 0 3px 3px 0;
    transform: rotate(42deg);
  }

  input:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 3px;
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 0 14px;
    align-items: baseline;
  }

  .head span {
    font-size: 15px;
    line-height: 1.35;
  }

  .about p {
    margin-top: 4px;
    font-size: 16.5px;
    line-height: 1.42;
    overflow-wrap: anywhere;
  }

  .left {
    margin-top: 14px;
    font-size: 16px;
    overflow-wrap: anywhere;
  }

  /* With 440px of space inside the pane, each note starts a little further in */
  @container chat (min-width: 532px) {
    ol > :global(li) {
      width: 82%;
      margin-left: calc(var(--i) * 6%);
    }

    /* Up to the end of the overlap */
    .words {
      padding-right: calc(100% * 6 / 82 + 12px);
    }
  }
</style>
