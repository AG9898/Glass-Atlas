<script lang="ts">
  // How a few notes link: one pane each, overlapping where two of them link, with the linking words in
  // the overlap. Pressing the words shows the sentence they are in (docs/styleguide.md section 3.5).
  // Used by the notes map and by the chat's Map answer.
  import { untrack } from 'svelte';
  import type { ClassValue, HTMLAnchorAttributes } from 'svelte/elements';
  import NotePane from '$lib/components/NotePane.svelte';
  import { canUseSpatialMotion, watchReducedMotionPreference } from '$lib/motion';
  import { moveWithArrows } from '$lib/utils/arrow-keys';
  import { MAP_COLUMNS, MAP_ROW_HEIGHT, type LayoutBox } from '$lib/utils/map-layouts';
  import type { NoteConnection } from '$lib/utils/note-connections';
  import { layoutFor, mapSet } from '$lib/utils/note-panes';

  type Props = {
    /** Two or more. With more than five, the map keeps the five that link to each other most. */
    notes: readonly { slug: string; title: string; category: string | null }[];
    /** The links between them. Links with any other note are ignored. */
    connections: readonly NoteConnection[];
    /** The note the map is about: underlined, and one of its links is the first one shown. */
    chosen?: string;
    /** Attributes for the link on a note's title, when it should do more than open the note. */
    titleLink?: (slug: string) => HTMLAnchorAttributes;
    /** Which link's sentence is shown, counted from the top. Without it, the map picks the first one. */
    choice?: number;
    /** Gets the chosen link in each direction. It then also has to tell screen readers the sentence. */
    onchoose?: (choice: number, links: readonly NoteConnection[]) => void;
  };

  let {
    notes,
    connections,
    chosen,
    titleLink = (slug) => ({ href: `/notes/${slug}` }),
    choice,
    onchoose,
  }: Props = $props();

  const SIZES = ['wide', 'narrow'] as const;

  const titles = $derived(new Map(notes.map(({ slug, title }) => [slug, title])));

  const map = $derived.by(() => {
    const { kept, left } = mapSet([...titles.keys()], connections);
    const layout = layoutFor(kept, connections);
    if (!layout) return null;

    const pairs = layout.links.map((pair, i) => {
      // Two notes that link both ways have two sentences. The chosen note's own comes first.
      const links = connections
        .filter(({ sourceSlug, targetSlug }) => pair.includes(sourceSlug) && pair.includes(targetSlug))
        .sort((a, b) => Number(b.sourceSlug === chosen) - Number(a.sourceSlug === chosen));
      return { key: pair.join(), links, wide: layout.wide.words[i], narrow: layout.narrow.words[i] };
    });

    return {
      wide: layout.wide.rows,
      narrow: layout.narrow.rows,
      left,
      panes: kept.map((slug, i) => ({
        slug,
        category: notes.find((note) => note.slug === slug)?.category,
        panePlace: place(layout.wide.panes[i], layout.narrow.panes[i]),
        titlePlace: place(layout.wide.titles[i], layout.narrow.titles[i]),
      })),
      // Tab and the arrow keys go through the overlaps from top to bottom
      pairs: pairs.sort((a, b) => fromTop(a.wide) - fromTop(b.wide)),
    };
  });
  type Pair = NonNullable<typeof map>['pairs'][number];

  function fromTop(box: LayoutBox | null): number {
    return box ? box[1] * MAP_COLUMNS.wide + box[0] : Infinity;
  }

  /** Both of a box's places as CSS values: across in percent, down in rows. */
  function place(wide: LayoutBox | null, narrow: LayoutBox | null): string {
    return [wide, narrow]
      .flatMap((box, i) => {
        if (!box) return [];
        const size = SIZES[i];
        const across = (cells: number) => `${(cells / MAP_COLUMNS[size]) * 100}%`;
        const [x, y, w, h] = box;
        return [`--${size}-x:${across(x)}`, `--${size}-y:${y}`, `--${size}-w:${across(w)}`, `--${size}-h:${h}`];
      })
      .join(';');
  }

  // --- The link whose sentence is shown ---

  let shownKey = $derived(map?.pairs[choice ?? -1]?.key ?? firstShown(map?.pairs ?? []));
  const shown = $derived(map?.pairs.find(({ key }) => key === shownKey));

  function show({ key, links }: Pair) {
    shownKey = key;
    onchoose?.(map?.pairs.findIndex((pair) => pair.key === key) ?? 0, links);
  }

  /** Prefers the chosen note's links, and words the author wrote over a plain title. */
  function firstShown(pairs: Pair[]): string | undefined {
    const score = ({ links: [link] }: Pair) =>
      (link.words !== titles.get(link.targetSlug) ? 2 : 0) +
      (chosen === link.sourceSlug || chosen === link.targetSlug ? 1 : 0);
    return [...pairs].sort((a, b) => score(b) - score(a))[0]?.key;
  }

  // --- Fitting the words ---

  const SMALLEST_TEXT = 12.5;
  const TALLEST_ROW = MAP_ROW_HEIGHT * 2;

  let field = $state<HTMLElement>();
  let width = $state(0);

  /** Shrinks long titles and words to their clear space. If that isn't enough, the rows get taller. */
  function fit() {
    if (!field?.offsetWidth) return;
    const boxes = [...field.querySelectorAll<HTMLElement>('.title, .words')].filter((b) => b.offsetWidth);
    for (let row = MAP_ROW_HEIGHT; row <= TALLEST_ROW; row += 4) {
      field.style.setProperty('--row', `${row}px`);
      if (boxes.map(shrink).every(Boolean)) return;
    }
  }

  function shrink(box: HTMLElement): boolean {
    box.style.fontSize = '';
    box.style.overflowWrap = '';
    box.style.paddingInline = '';
    const style = getComputedStyle(box);
    const text = box.firstElementChild as HTMLElement;
    const height = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const isTooWide = () => text.scrollWidth > text.clientWidth;
    const fits = () => text.offsetHeight <= height && !isTooWide();

    let size = parseFloat(style.fontSize);
    while (!fits() && size > SMALLEST_TEXT) {
      size = Math.max(SMALLEST_TEXT, size - 0.5);
      box.style.fontSize = `${size}px`;
    }
    // A long word can use the space at its sides. It is only broken when that isn't enough.
    if (isTooWide()) box.style.paddingInline = '2px';
    if (isTooWide()) box.style.overflowWrap = 'anywhere';
    return fits();
  }

  $effect(() => {
    void map;
    void width;
    untrack(fit);
  });

  $effect(() => {
    document.fonts.addEventListener('loadingdone', fit);
    return () => document.fonts.removeEventListener('loadingdone', fit);
  });

  // --- Moving to another set of notes: panes that stay glide to their new place, the rest fade in ---

  // As `--move` in app.css. What fades in waits for the panes, and is there when they are.
  const TIME = 550;
  const GLIDE = { duration: TIME, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' } as const;
  const FADE = { ...GLIDE, duration: TIME - 180, delay: 180 } as const;

  const places = new Map<string, DOMRect>();

  function movingParts(): HTMLElement[] {
    return [...(field?.querySelectorAll<HTMLElement>('[data-part]') ?? [])];
  }

  function remember() {
    places.clear();
    for (const part of movingParts()) {
      if (part.offsetWidth) places.set(part.dataset.part!, part.getBoundingClientRect());
    }
  }

  function stop() {
    for (const animation of field?.getAnimations({ subtree: true }) ?? []) animation.cancel();
  }

  function glide() {
    stop();
    if (places.size === 0 || !field?.offsetWidth || !canUseSpatialMotion()) return;

    for (const part of movingParts()) {
      const from = places.get(part.dataset.part!);
      if (!from) {
        part.animate({ opacity: [0, 1] }, FADE);
        continue;
      }
      const to = part.getBoundingClientRect();
      // A pane is only a surface, so it can be stretched. Text can't.
      const scale = part.dataset.part!.startsWith('pane')
        ? ` scale(${from.width / to.width}, ${from.height / to.height})`
        : '';
      const start = `translate(${from.left - to.left}px, ${from.top - to.top}px)${scale}`;
      part.animate({ transform: [start, 'none'], transformOrigin: ['0 0', '0 0'] }, GLIDE);
    }
    for (const words of field.querySelectorAll('.words')) {
      words.animate({ opacity: [0, 0, 1], offset: [0, 0.6, 1] }, TIME);
    }
  }

  // One runs before the page changes and one after
  $effect.pre(() => {
    void map;
    untrack(remember);
  });

  $effect(() => {
    void map;
    untrack(glide);
  });

  // Also when the visitor turns motion off halfway, or leaves
  $effect(() => {
    const unwatch = watchReducedMotionPreference((isReduced) => {
      if (isReduced) untrack(stop);
    });
    return () => {
      unwatch();
      stop();
    };
  });
</script>

{#snippet button(pair: Pair, className: ClassValue, style?: string)}
  {@const link = pair.links[0]}
  <button
    type="button"
    class={className}
    {style}
    aria-pressed={pair.key === shownKey}
    aria-label="{titles.get(link.sourceSlug)} links to {titles.get(link.targetSlug)}: {link.words}"
    onclick={() => show(pair)}
    onkeydown={moveWithArrows}
  >
    <span>{link.words}</span>
  </button>
{/snippet}

{#if map}
  <div class="pane-map">
    <div
      class="field"
      style="--wide-rows:{map.wide};--narrow-rows:{map.narrow};--row:{MAP_ROW_HEIGHT}px"
      bind:this={field}
      bind:clientWidth={width}
    >
      {#each map.panes as { slug, category, panePlace } (slug)}
        <NotePane {category} class="pane" style={panePlace} data-part="pane {slug}" />
      {/each}
      {#each map.panes as { slug, titlePlace } (slug)}
        <a
          {...titleLink(slug)}
          class="title"
          aria-current={slug === chosen ? 'true' : undefined}
          style={titlePlace}
          data-part="title {slug}"><span>{titles.get(slug)}</span></a
        >
      {/each}
      {#if map.pairs.length > 0}
        <div role="group" aria-label="Words that link these notes">
          {#each map.pairs as pair (pair.key)}
            {@render button(
              pair,
              ['words', !pair.wide && 'not-wide', !pair.narrow && 'not-narrow'],
              place(pair.wide, pair.narrow),
            )}
          {/each}
        </div>
      {/if}
    </div>

    {#each SIZES as size (size)}
      {@const listed = map.pairs.filter((pair) => !pair[size])}
      {#if listed.length > 0}
        <div class="listed {size}" role="group" aria-label="Also linked">
          <span aria-hidden="true">Also linked</span>
          {#each listed as pair (pair.key)}{@render button(pair, 'listed-words')}{/each}
        </div>
      {/if}
    {/each}

    {#if map.left.length > 0}
      <p class="left">
        Not shown: {#each map.left as slug, i (slug)}{i === 0
            ? ''
            : i === map.left.length - 1
              ? ' and '
              : ', '}<a {...titleLink(slug)}>{titles.get(slug)}</a>{/each}
      </p>
    {/if}

    {#if shown}
      <div class="sentence" aria-live={onchoose ? undefined : 'polite'}>
        {#each shown.links as { sourceSlug, targetSlug, words, sentence, wordsStart, section } (sourceSlug)}
          <blockquote>
            {sentence.slice(0, wordsStart)}<strong>{words}</strong>{sentence.slice(
              wordsStart + words.length,
            )}
          </blockquote>
          <p>
            In <a href="/notes/{sourceSlug}#{section?.id ?? 'opening'}">{titles.get(sourceSlug)}</a>,
            linking to <a href="/notes/{targetSlug}">{titles.get(targetSlug)}</a>
          </p>
        {/each}
      </div>
    {/if}
  </div>
{/if}

<style>
  /* Everything follows the width of the map, not the window, so it can go in a narrow pane */
  .pane-map {
    container-type: inline-size;
  }

  .field {
    position: relative;
    height: calc(var(--narrow-rows) * var(--row));
  }

  /* Drawn 2px in on every side, which keeps notes that don't link apart */
  .field :global(.pane),
  .title,
  .words {
    position: absolute;
    left: calc(var(--narrow-x) + 2px);
    top: calc(var(--narrow-y) * var(--row) + 2px);
    width: calc(var(--narrow-w) - 4px);
    height: calc(var(--narrow-h) * var(--row) - 4px);
  }

  .title {
    display: flex;
    padding: 8px 11px;
    overflow: hidden;
    color: inherit;
    font: 700 16px/1.15 var(--his);
    text-decoration: none;
  }

  .title span,
  .words span {
    min-width: 0;
    height: fit-content;
  }

  .title:hover,
  .title[aria-current] {
    text-decoration: underline;
    text-decoration-thickness: 2px;
  }

  /* Inside the box, because it reaches the edge of the map */
  .title:focus-visible,
  .words:focus-visible {
    outline-offset: -4px;
  }

  button {
    border: 1px solid transparent;
    background: none;
    color: inherit;
    cursor: pointer;
  }

  .words {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 3px 4px;
    overflow: hidden;
    font: italic 500 14.5px/1.17 var(--his);
    text-align: center;
  }

  button:hover {
    border-color: currentColor;
  }

  button[aria-pressed='true'] {
    background: var(--ink);
    color: var(--page);
  }

  .listed,
  .left,
  .sentence {
    overflow-wrap: anywhere;
  }

  .listed {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    margin-top: 12px;
    color: var(--soft);
    font-size: 15px;
  }

  .listed-words {
    min-height: 44px;
    padding: 4px 12px;
    border-color: var(--line);
    font: italic 500 15px/1.2 var(--his);
  }

  .listed-words:not([aria-pressed='true']) {
    color: var(--ink);
  }

  .left {
    margin: 12px 0 0;
    font-size: 16px;
  }

  .left a,
  .sentence a {
    color: inherit;
    text-decoration: underline;
  }

  .sentence {
    min-height: 132px;
    margin-top: 14px;
    padding: 18px 20px;
    border: 1px solid var(--line);
  }

  .sentence blockquote {
    margin: 0 0 8px;
    font: 400 19px/1.36 var(--his);
    text-wrap: pretty;
  }

  .sentence p {
    margin: 0;
    font-size: 15px;
    line-height: 1.35;
  }

  .sentence p + blockquote {
    margin-top: 18px;
  }

  @container (max-width: 559px) {
    .not-narrow,
    .listed.wide {
      display: none;
    }
  }

  @container (min-width: 560px) {
    .field {
      height: calc(var(--wide-rows) * var(--row));
    }

    .field :global(.pane),
    .title,
    .words {
      left: calc(var(--wide-x) + 2px);
      top: calc(var(--wide-y) * var(--row) + 2px);
      width: calc(var(--wide-w) - 4px);
      height: calc(var(--wide-h) * var(--row) - 4px);
    }

    .title {
      font-size: 19px;
    }

    .not-wide,
    .listed.narrow {
      display: none;
    }
  }
</style>
