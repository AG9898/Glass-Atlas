<script lang="ts">
  // The component an answer comes with, on the chat pane's own topic colours. All of them take only
  // what the server filled in from the notes, and show it as text. A new one also needs reading in
  // chat-stream.ts, and words for screen readers in conversation.svelte.ts.
  import Compare from './Compare.svelte';
  import { conversation, type Exchange } from './conversation.svelte';
  import NoteMap from './NoteMap.svelte';
  import Passage from './Passage.svelte';
  import ReadingPath from './ReadingPath.svelte';
  import Steps from './Steps.svelte';
  import Timeline from './Timeline.svelte';

  type Props = {
    exchange: Exchange;
    /** The answer has only just come in, so the component opens. */
    isNew: boolean;
  };

  let { exchange, isNew }: Props = $props();

  const component = $derived(exchange.extras?.component);
  const choice = $derived(exchange.choice ?? 0);
  const choose = (next: number) => conversation.choose(exchange, next);
</script>

{#if component}
  <div class={['component', { isNew, overlapping: component.use === 'path' || component.use === 'map' }]}>
    {#if component.use === 'compare'}
      <Compare {...component} {choice} onchoose={choose} />
    {:else if component.use === 'path'}
      <ReadingPath {...component} />
    {:else if component.use === 'passage'}
      <Passage {...component} isOpen={choice === 1} ontoggle={(isOpen) => choose(Number(isOpen))} />
    {:else if component.use === 'timeline'}
      <Timeline {...component} {choice} onchoose={choose} />
    {:else if component.use === 'steps'}
      <Steps {...component} {choice} onchoose={choose} />
    {:else if component.use === 'map'}
      <NoteMap {...component} choice={exchange.choice} onchoose={choose} />
    {/if}
  </div>
{/if}

<style>
  .component {
    --topic-blue: var(--chat-topic-blue);
    --topic-amber: var(--chat-topic-amber);
    --topic-pink: var(--chat-topic-pink);
    --topic-green: var(--chat-topic-green);
    margin-top: 24px;
  }

  /* Two ambers can lie on top of each other here */
  .overlapping {
    --topic-amber: var(--chat-topic-amber-path);
  }

  .isNew {
    animation: open 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
  }

  @keyframes open {
    from {
      clip-path: inset(0 0 100% 0);
    }
    to {
      clip-path: inset(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .isNew {
      animation: none;
    }
  }
</style>
