<script lang="ts">
  // A small picture of a note: its pane, as tall as the note is long, with the panes of up to four
  // notes it links with laid over the edges. The lengths are in --u, so the picture can be scaled.
  import { onMount, tick, untrack } from 'svelte';
  import NotePane from './NotePane.svelte';
  import { canUseSpatialMotion } from '$lib/motion';

  type Props = {
    category: string | null;
    words: number;
    linkedCategories: (string | null)[];
    /** Whether the linked panes drift into place as the picture comes into view. Read once. */
    moves?: boolean;
  };

  let { category, words, linkedCategories, moves = true }: Props = $props();

  const LONGEST = 2000; // words; longer notes are drawn at the same height
  const height = $derived(Math.round(66 + Math.min(1, words / LONGEST) * 62));
  const top = $derived((176 - height) / 2);

  // They overlap the note's own pane and never each other. `from` is where each one starts, clear of it.
  const places = $derived([
    { x: 132, y: top - 16, w: 92, h: height / 2, from: '48px -6px' },
    { x: 16, y: top + height - 26, w: 86, h: 46, from: '-6px 30px' },
    { x: 118, y: top + height - 34, w: 82, h: 50, from: '8px 38px' },
    { x: 16, y: top - 12, w: 64, h: 40, from: '-6px -32px' },
  ]);

  const box = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) =>
    `--x:${x};--y:${y};--w:${w};--h:${h}`;

  let picture: HTMLElement | undefined;
  let still = $state(untrack(() => !moves));
  let apart = $state(false);

  // Panes on screen at first paint move by CSS alone. The rest are held apart until they are seen.
  onMount(() => {
    if (still || !picture) return;
    if (linkedCategories.length === 0 || !canUseSpatialMotion()) {
      still = true;
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const ratio = entries[entries.length - 1].intersectionRatio;
        if (!apart && ratio === 0) apart = true;
        else if (!apart || ratio >= 0.6) {
          apart = false;
          observer.disconnect();
          void settle();
        }
      },
      { threshold: [0, 0.6] },
    );
    observer.observe(picture);
    return () => observer.disconnect();
  });

  /** After they have met, or going to the map and back to the list would make them meet again. */
  async function settle() {
    await tick();
    const moving = picture?.getAnimations({ subtree: true }) ?? [];
    await Promise.allSettled(moving.map(({ finished }) => finished));
    still = true;
  }
</script>

<span class="picture" class:still class:apart bind:this={picture}>
  <NotePane {category} tag="span" class="picture-pane" style={box({ x: 36, y: top, w: 140, h: height })} />
  {#each linkedCategories.slice(0, places.length) as linkedCategory, i (i)}
    <NotePane
      category={linkedCategory}
      tag="span"
      class="picture-pane picture-linked"
      style="{box(places[i])};--from:{places[i].from}"
    />
  {/each}
</span>

<style>
  .picture {
    position: relative;
    display: block;
    width: calc(236 * var(--u, 1px));
    height: calc(176 * var(--u, 1px));
  }

  .picture :global(.picture-pane) {
    position: absolute;
    left: calc(var(--x) * var(--u, 1px));
    top: calc(var(--y) * var(--u, 1px));
    width: calc(var(--w) * var(--u, 1px));
    height: calc(var(--h) * var(--u, 1px));
  }

  @media screen and (prefers-reduced-motion: no-preference) {
    .picture :global(.picture-linked) {
      animation: meet var(--move) backwards;
    }

    .still :global(.picture-linked) {
      animation: none;
    }

    /* Taking this class off starts the animation again */
    .apart :global(.picture-linked) {
      animation: none;
      translate: var(--from);
    }
  }

  @keyframes meet {
    from {
      translate: var(--from);
    }
  }
</style>
