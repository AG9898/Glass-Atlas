<script lang="ts" generics="T">
  // Shows one of several texts. The others are laid out too, only hidden, so it is always as tall as
  // the longest needs and choosing another never moves the page.
  import type { Snippet } from 'svelte';

  // eslint-disable-next-line no-undef -- T is declared in the script tag
  type Props = { items: readonly T[]; choice: number; children: Snippet<[item: T]> };

  let { items, choice, children }: Props = $props();
</script>

<div class="texts">
  {#each items as item, i}
    <div class={{ off: i !== choice }}>{@render children(item)}</div>
  {/each}
</div>

<style>
  .texts {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1fr);
  }

  .texts > div {
    display: flex;
    grid-area: 1 / 1;
    flex-direction: column;
  }

  .off {
    visibility: hidden;
  }
</style>
