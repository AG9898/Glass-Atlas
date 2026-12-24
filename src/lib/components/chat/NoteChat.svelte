<script lang="ts">
  // The chat of a note page: beside the note from 1240px, and on narrower screens a bar at the bottom
  // that opens it in a sheet. There is never more than one chat pane in the page.
  // An answer that arrives while the sheet is closed isn't announced: whoever closed it went back to
  // reading, and the bar doesn't change for anyone. It is there when the sheet opens.
  import { onMount, type Snippet } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import Sheet from '$lib/components/ui/Sheet.svelte';
  import ChatPane from './ChatPane.svelte';
  import { conversation } from './conversation.svelte';
  import { noteQuestions } from './suggested-questions';

  type Props = {
    noteSlug: string;
    /** The author linked it with other notes. */
    hasLinks: boolean;
    /** The note's contents, when it has any. */
    contents?: Snippet;
  };

  let { noteSlug, hasLinks, contents }: Props = $props();

  // The server doesn't know, so it draws both and the CSS below shows one.
  const isWide = new MediaQuery('min-width: 1240px', true);
  const questions = $derived(noteQuestions(hasLinks));
  const label = 'Ask about this note';

  let pane = $state<ChatPane>();
  let chatSheet = $state<Sheet>();
  let contentsSheet = $state<Sheet>();
  // Until the page's scripts run, the buttons do nothing.
  let ready = $state(false);

  onMount(() => {
    ready = true;
    void conversation.load(); // so that it is there when the sheet opens
  });

  /** Puts the keyboard in the chat, wherever that is. */
  export function open() {
    if (isWide.current) pane?.focusBox();
    else void chatSheet?.open();
  }
</script>

{#if isWide.current}
  <div class="beside">
    <div class="scroller">
      <h2 class="sr">Chat</h2>
      <ChatPane place="column" {noteSlug} {questions} {label} bind:this={pane} />
    </div>
  </div>
{:else}
  <Sheet title={label} isChat bind:this={chatSheet}>
    <ChatPane place="sheet" {noteSlug} {questions} label="Your question" hideLabel />
  </Sheet>
  {#if contents}
    <Sheet title="Contents" bind:this={contentsSheet}>{@render contents()}</Sheet>
  {/if}
{/if}

<div class="ask-bar">
  <button type="button" class="ask" aria-haspopup="dialog" disabled={!ready} onclick={open}>{label}</button>
  {#if contents}
    <button type="button" aria-haspopup="dialog" disabled={!ready} onclick={() => contentsSheet?.open()}>
      Contents
    </button>
  {/if}
</div>

<style>
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }

  /* The scrollbar goes in the page's margin, past the 28px that the used notes stick out, so it takes
     nothing away from the chat. */
  .scroller {
    position: sticky;
    top: 16px;
    max-height: min(100vh - 32px, 900px);
    max-height: min(100dvh - 32px, 900px);
    margin-right: calc(-1 * var(--gut));
    overflow: hidden auto;
    scroll-padding-block: 20px;
    scrollbar-width: thin;
  }

  .scroller > :global(.chat) {
    width: 420px;
  }

  .ask-bar {
    display: none;
  }

  @media (max-width: 1239px) {
    .beside {
      display: none;
    }

    .ask-bar {
      position: fixed;
      inset: auto 0 0;
      z-index: 6;
      display: flex;
      gap: 8px;
      box-sizing: border-box;
      min-height: calc(66px + env(safe-area-inset-bottom, 0px));
      padding: 8px 8px calc(8px + env(safe-area-inset-bottom, 0px)) var(--gut);
      background: var(--chat);
      color: var(--on);
    }

    /* Room for the bar after the footer, and above it for whatever gets the focus */
    :global(body:has(.ask-bar)) {
      padding-bottom: calc(66px + env(safe-area-inset-bottom, 0px));
    }

    :global(html:has(.ask-bar)) {
      scroll-padding-bottom: calc(80px + env(safe-area-inset-bottom, 0px));
    }
  }

  @media (scripting: none) {
    .ask-bar {
      display: none;
    }

    :global(body:has(.ask-bar)) {
      padding-bottom: 0;
    }
  }

  button {
    padding: 0 14px;
    border: 0;
    background: none;
    color: inherit;
    font: 500 17px var(--site);
    text-decoration: underline;
    text-underline-offset: 0.2em;
    cursor: pointer;
  }

  button:hover {
    text-decoration-thickness: 2px;
  }

  button:focus-visible {
    outline-offset: -6px;
  }

  .ask {
    flex: 1;
    background: var(--on);
    color: var(--chat);
    font-size: 18px;
    font-weight: 600;
    text-align: left;
    text-decoration: none;
  }

  .ask:hover {
    text-decoration: underline;
  }
</style>
