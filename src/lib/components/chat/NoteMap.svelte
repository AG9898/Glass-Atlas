<script lang="ts">
  // How a few notes link: the same map as on the notes page, in the chat pane's colours.
  import PaneMap from '$lib/components/PaneMap.svelte';
  import type { AnswerComponent } from '$lib/utils/chat-components';
  import { conversation } from './conversation.svelte';

  type Props = Pick<Extract<AnswerComponent, { use: 'map' }>, 'notes' | 'connections'> & {
    /** Which link's sentence is shown. Before a choice, the map picks one. */
    choice: number | undefined;
    onchoose: (choice: number) => void;
  };

  let { notes, connections, choice, onchoose }: Props = $props();
</script>

<div>
  <PaneMap
    {notes}
    {connections}
    {choice}
    onchoose={(next, links) => {
      onchoose(next);
      conversation.announcement = links.map(({ sentence }) => sentence).join(' ');
    }}
  />
  {#if connections.length === 0}<p>These notes don’t link to each other.</p>{/if}
</div>

<style>
  div {
    --ink: var(--on);
    --page: var(--chat);
    --soft: var(--on-soft);
    --line: var(--on-line);
  }

  p {
    margin: 12px 0 0;
    font-size: 16px;
  }
</style>
