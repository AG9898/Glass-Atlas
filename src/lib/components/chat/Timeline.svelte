<script lang="ts">
  // Notes at their true dates, with a line from each button to its day. Choosing one shows what the
  // note says. A note without a date stays off the line and says so.
  import NotePane from '$lib/components/NotePane.svelte';
  import { moveWithArrows } from '$lib/utils/arrow-keys';
  import type { AnswerComponent } from '$lib/utils/chat-components';
  import { topicTint } from '$lib/utils/note-panes';
  import { dateInWords } from '$lib/utils/note-text';
  import { DATE_BUTTON, placeDates } from '$lib/utils/timeline';
  import { conversation } from './conversation.svelte';
  import NoteTitle from './NoteTitle.svelte';
  import OneAtATime from './OneAtATime.svelte';
  import Quote from './Quote.svelte';
  import SectionLink from './SectionLink.svelte';

  type Props = Pick<Extract<AnswerComponent, { use: 'timeline' }>, 'stops'> & {
    /** Which stop is shown. */
    choice: number;
    onchoose: (choice: number) => void;
  };

  let { stops, choice, onchoose }: Props = $props();

  type Stop = Props['stops'][number];

  // Dates are stored in UTC, and every page shows them in it
  const dayFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  const dated = $derived(
    stops.flatMap(({ note }) => {
      if (note.publishedAt === null) return [];
      const date = new Date(note.publishedAt);
      return [{ note, time: date.setUTCHours(0, 0, 0, 0), day: dayFormat.format(date), year: date.getUTCFullYear() }];
    }),
  );
  const undated = $derived(stops.slice(dated.length));
  const years = $derived([dated[0].year, dated[dated.length - 1].year]);

  let width = $state(0);
  const places = $derived(placeDates(dated.map(({ time }) => time), width));
  const rows = $derived(Math.max(...places.map(({ row }) => row)) + 1);

  const AXIS_BOTTOM = 36;
  const BUTTON_TOP = 50;
  const ROW = DATE_BUTTON.height + 3;

  /** A date button already says which note it is, so only the quote is left to say. */
  function choose(next: number) {
    onchoose(next);
    conversation.announcement = stops[next].quote?.text ?? '';
  }

  function move(step: number) {
    const next = choice + step;
    if (next < 0 || next >= dated.length) return;
    onchoose(next);
    const { note, quote } = stops[next];
    conversation.announcement = `${dateInWords(note.publishedAt)}, ${note.title}. ${quote?.text ?? ''}`;
  }
</script>

{#snippet mover(label: string, step: number)}
  <button
    type="button"
    class="pill"
    aria-disabled={choice + step < 0 || choice + step >= dated.length}
    onclick={() => move(step)}
  >
    {label}
  </button>
{/snippet}

<div class="timeline">
  <div role="group" aria-label="Notes by date">
    {#if years[0] !== years[1]}
      <p class="years" aria-hidden="true"><span>{years[0]}</span><span>{years[1]}</span></p>
    {/if}
    <div
      class="line"
      style="height:{BUTTON_TOP + rows * ROW - 3}px;--w:{DATE_BUTTON.width}px;--h:{DATE_BUTTON.height}px"
      bind:clientWidth={width}
    >
      <svg aria-hidden="true">
        {#each places as { x, buttonX, row }}
          <path class="day" d="M{x} 18V{AXIS_BOTTOM}" />
          <path d="M{x} {AXIS_BOTTOM}L{buttonX} {BUTTON_TOP + row * ROW}" />
        {/each}
      </svg>
      {#each dated as { note, day, year }, i (note.slug)}
        <button
          type="button"
          class="date"
          style="left:{places[i].buttonX}px;top:{BUTTON_TOP + places[i].row * ROW}px"
          style:--g={topicTint(note.category)}
          aria-pressed={i === choice}
          aria-label="{day}, {year}: {note.title}"
          onclick={() => choose(i)}
          onkeydown={moveWithArrows}
        >
          {day}
        </button>
      {/each}
    </div>
    {#each undated as { note }, i (note.slug)}
      <button
        type="button"
        class="undated"
        aria-pressed={dated.length + i === choice}
        onclick={() => choose(dated.length + i)}
        onkeydown={moveWithArrows}
      >
        <b>{note.title}</b> <span>has no date, so it isn’t on the line</span>
      </button>
    {/each}
  </div>

  <NotePane category={stops[choice].note.category} class="shown">
    <OneAtATime items={stops} {choice}>
      {#snippet children({ note, quote }: Stop)}
        <p>{dateInWords(note.publishedAt)}</p>
        {#if quote}
          <Quote text={quote.text} />
          <p>In <SectionLink {note} section={quote.section}>{note.title}</SectionLink></p>
        {:else}
          <NoteTitle {note} underlined />
        {/if}
      {/snippet}
    </OneAtATime>
    <div class={['actions', { off: choice >= dated.length }]}>
      {@render mover('Earlier', -1)}
      {@render mover('Later', 1)}
    </div>
  </NotePane>
</div>

<style>
  .years {
    display: flex;
    justify-content: space-between;
    margin: 0 0 -6px;
    color: var(--on-soft);
    font-size: 15px;
  }

  .line {
    position: relative;
  }

  .line::before {
    content: '';
    position: absolute;
    inset: 26px 0 auto;
    height: 2px;
    background: var(--on-line);
  }

  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  path {
    fill: none;
    stroke: var(--on-soft);
  }

  .day {
    stroke: var(--on);
    stroke-width: 2px;
  }

  .date,
  .undated {
    border: 0;
    color: var(--on);
    cursor: pointer;
  }

  /* The pane's own colour is under the tint, so that lines to a second row pass behind */
  .date {
    position: absolute;
    width: var(--w);
    height: var(--h);
    margin-left: calc(var(--w) / -2);
    padding: 0;
    background: linear-gradient(var(--g), var(--g)), var(--chat);
    font: 600 14.5px/1.1 var(--site);
    white-space: nowrap;
  }

  .date:hover,
  .undated:hover b {
    text-decoration: underline;
  }

  .undated {
    display: flex;
    flex-wrap: wrap;
    gap: 0 12px;
    align-items: center;
    width: 100%;
    min-height: 44px;
    margin-top: 12px;
    padding: 6px 12px;
    border: 1px dashed var(--on-soft);
    background: none;
    font: 400 15px/1.3 var(--site);
    text-align: left;
    overflow-wrap: anywhere;
  }

  .undated > * {
    min-width: 0;
  }

  .date[aria-pressed='true'],
  .undated[aria-pressed='true'] {
    background: var(--on);
    color: var(--chat);
  }

  .date:focus-visible,
  .undated:focus-visible {
    z-index: 1;
    outline: 3px solid var(--on);
    outline-offset: 3px;
  }

  .timeline > :global(.shown) {
    --quote: 22px/1.36;
    display: flex;
    flex-direction: column;
    min-height: 236px;
    margin-top: 14px;
    padding: 18px 20px;
  }

  p {
    margin: 0;
    font-size: 15px;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  p:first-child {
    margin-bottom: 8px;
  }

  :global(blockquote) + p {
    margin-top: 12px;
  }

  .off {
    visibility: hidden;
  }

  /* It stays, so that pressing Later twice never lands on Earlier */
  .actions .pill[aria-disabled='true'] {
    border-color: color-mix(in srgb, var(--on) 35%, transparent);
    background: none;
    color: color-mix(in srgb, var(--on) 80%, transparent);
    cursor: default;
  }
</style>
