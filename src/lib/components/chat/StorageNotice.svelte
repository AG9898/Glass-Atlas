<script lang="ts">
  // Says what is kept of the conversation, and deletes it. Goes with every question box.
  import { tick } from 'svelte';
  import { conversation } from './conversation.svelte';

  type Props = {
    /** Called once the conversation is gone, because the button that had the focus is gone too. */
    ondelete: () => void;
    label?: string;
  };

  let { ondelete, label = 'Delete this conversation now' }: Props = $props();

  const id = $props.id();
  let step = $state<'idle' | 'asking' | 'deleting' | 'failed'>('idle');
  let button = $state<HTMLButtonElement>();

  async function goTo(next: typeof step) {
    step = next;
    await tick();
    button?.focus();
  }

  async function deleteAll() {
    step = 'deleting';
    if (await conversation.delete()) {
      step = 'idle';
      ondelete();
    } else {
      step = 'failed';
    }
  }
</script>

{#if conversation.arrivalError}<p class="notice">{conversation.arrivalError}</p>{/if}
<p class="notice">
  I keep questions and answers for 24 hours, without your name, then delete them. If you continue on my
  portfolio, it gets a copy, deleted after the same 24 hours.
  {#if step !== 'idle'}
    <span class="ask" role="group" aria-labelledby={id}>
      <span {id}>
        {step === 'failed' ? 'That didn’t work, so it is still saved. Try again?' : 'Delete the whole conversation?'}
      </span>
      <button type="button" aria-disabled={step === 'deleting'} onclick={deleteAll} bind:this={button}>Delete it</button>
      <button type="button" onclick={() => goTo('idle')}>Keep it</button>
    </span>
  {:else if conversation.exchanges.length > 0}
    <button type="button" onclick={() => goTo('asking')} bind:this={button}>{label}</button>
  {/if}
</p>

<style>
  .notice {
    margin: 12px 0 0;
    color: var(--on-soft);
    font-size: 15px;
    line-height: 1.45;
  }

  .ask {
    color: var(--on);
  }

  .ask button {
    margin-left: 4px;
  }

  button {
    /* Tall enough to tap without moving the lines apart */
    margin: -10px -4px;
    padding: 10px 4px;
    border: 0;
    background: none;
    color: var(--on);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 0.2em;
    cursor: pointer;
  }

  button:hover {
    text-decoration-thickness: 2px;
  }

  button:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: -4px;
  }
</style>
