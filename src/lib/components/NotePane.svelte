<script lang="ts">
  // One note as a flat pane of glass, tinted by its topic (docs/styleguide.md section 3.1).
  // It draws only the surface: size, padding and position come from where it is used.
  import type { Snippet } from 'svelte';
  import type { ClassValue } from 'svelte/elements';
  import { topicTint } from '$lib/utils/note-panes';

  type Props = {
    category: string | null | undefined;
    tag?: 'div' | 'li' | 'article' | 'section' | 'blockquote' | 'span';
    class?: ClassValue;
    style?: string;
    'data-part'?: string;
    children?: Snippet;
  };

  let {
    category,
    tag = 'div',
    class: className = '',
    style,
    'data-part': part,
    children,
  }: Props = $props();
</script>

<svelte:element
  this={tag}
  class={['note-pane', className]}
  {style}
  style:--g={topicTint(category)}
  data-part={part}
>
  {@render children?.()}
</svelte:element>

<style>
  .note-pane {
    background: var(--g);
    box-shadow: inset -2px -2px 0 rgb(0 0 0 / 0.16);
  }
</style>
