<script lang="ts">
  // A panel over the bottom of the page. It is the browser's own modal dialog, which keeps the focus
  // inside, closes with Escape and gives the focus back without moving the page.
  import { tick, type Snippet } from 'svelte';
  import { onNavigate } from '$app/navigation';
  import { phoneKeyboard } from '$lib/utils/phone-keyboard.svelte';

  type Props = {
    title: string;
    /** In the chat's colours, and always the same height. Otherwise it is as tall as it needs to be. */
    isChat?: boolean;
    /** Made when it first opens, and kept: what is in it stays as the visitor left it. */
    children: Snippet;
  };

  let { title, isChat = false, children }: Props = $props();

  const id = $props.id();
  const keyboard = phoneKeyboard();
  let dialog: HTMLDialogElement;
  let wasOpened = $state(false);
  let hasScrollbar = $state(false);
  let startedOutside = false;

  export async function open() {
    wasOpened = true;
    hasScrollbar = window.innerWidth > document.documentElement.clientWidth;
    await tick();
    dialog?.showModal();
  }

  const close = () => dialog.close();

  // Only once the next page is there, so a slow one doesn't show the old page again.
  onNavigate(close);

  // Selecting text and letting go outside also ends in a click on the dialog itself.
  function onpointerdown({ target }: PointerEvent) {
    startedOutside = target === dialog;
  }

  function onclick(event: MouseEvent) {
    if (event.target === dialog && startedOutside) return close();
    const link = (event.target as Element).closest('a');
    const opensElsewhere = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
    if (!link?.hash || opensElsewhere) return;
    // A place on this page. The browser goes there next.
    if (link.href.split('#')[0] === window.location.href.split('#')[0]) close();
  }
</script>

<dialog
  class={['ga-sheet', { isChat, 'ga-keeps-gutter': hasScrollbar }]}
  aria-labelledby={id}
  style:--keyboard="{keyboard.height}px"
  bind:this={dialog}
  {onpointerdown}
  {onclick}
>
  {#if wasOpened}
    <div class="head">
      <h2 {id}>{title}</h2>
      <button type="button" onclick={close}>Close</button>
    </div>
    <div class="body">{@render children()}</div>
  {/if}
</dialog>

<style>
  /* The page behind stays where it is, and doesn't become wider without its scrollbar */
  :global(html:has(.ga-sheet[open])) {
    overflow: hidden;
  }

  :global(html:has(.ga-keeps-gutter[open])) {
    scrollbar-gutter: stable;
  }

  .ga-sheet {
    position: fixed;
    inset: auto 0 0;
    flex-direction: column;
    width: min(100%, 900px);
    max-width: none;
    height: auto;
    max-height: 82vh;
    max-height: 82dvh;
    margin: 0 auto;
    padding: 0;
    border: 0;
    background: var(--page);
    color: var(--ink);
  }

  .ga-sheet[open] {
    display: flex;
  }

  .ga-sheet::backdrop {
    background: rgb(0 0 0 / 0.6);
  }

  /* Above a phone's keyboard. With little room left, it uses all of it. */
  .isChat {
    top: clamp(0px, 100vh - var(--keyboard) - 400px, 12vh);
    top: clamp(0px, 100dvh - var(--keyboard) - 400px, 12dvh);
    bottom: var(--keyboard);
    max-height: none;
    background: var(--chat);
    color: var(--on);
  }

  .isChat .body {
    scrollbar-color: var(--on-line) transparent;
  }

  .head {
    display: flex;
    flex: none;
    gap: 16px;
    align-items: center;
    justify-content: space-between;
    padding: 10px 32px 2px;
  }

  h2 {
    margin: 0;
    font: 600 18px/1.3 var(--site);
    letter-spacing: 0;
  }

  button {
    min-width: 44px;
    min-height: 44px;
    padding: 0;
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

  .body {
    flex: 1;
    min-height: 0;
    padding-bottom: env(safe-area-inset-bottom, 0px);
    overflow-y: auto;
    overscroll-behavior: contain;
    scroll-padding-block: 20px;
  }

  @media (max-width: 899px) {
    .head {
      padding-inline: 20px;
    }
  }
</style>
