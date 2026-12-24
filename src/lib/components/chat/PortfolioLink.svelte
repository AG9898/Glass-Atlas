<script lang="ts">
  // Goes on at adenguo.com, on the page an answer was about. The address is a plain link. An ordinary
  // press asks for a code first, so that the conversation comes along.
  import type { PortfolioLink } from '$lib/utils/chat-components';
  import { withHandoffCode } from '$lib/utils/portfolio-link';
  import { conversation } from './conversation.svelte';

  let { link }: { link: PortfolioLink } = $props();

  /** Long enough for a slow page to take over. After that, a press may try again. */
  const LEAVING_MS = 8000;
  let isLeaving = $state(false);

  // The portfolio shows this site in a frame, and can't be framed itself, so it needs a window of its
  // own from there. The chat's cookie doesn't reach a frame on another site: there is no code to make.
  const isFramed = typeof window !== 'undefined' && window.top !== window;

  async function leave(event: MouseEvent) {
    // A new tab or window gets the plain address.
    if (isFramed || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (isLeaving) return;
    isLeaving = true;
    const { url } = link;
    const code = await conversation.makeHandoffCode();
    location.assign(code ? withHandoffCode(url, code) : url);
    setTimeout(() => (isLeaving = false), LEAVING_MS);
  }
</script>

<!-- Back can bring this page back just as it was left -->
<svelte:window onpageshow={() => (isLeaving = false)} />

<p>
  {#if link.isSource}<span>This answer comes from my portfolio.</span>{/if}
  <a class={{ leaving: isLeaving }} href={link.url} target={isFramed ? '_blank' : undefined} onclick={leave}
    >Continue on my portfolio{link.label ? `: ${link.label}` : ''}&#8288;<svg viewBox="0 0 12 12" aria-hidden="true"
      ><path d="M2.5 9.5l7-7M4 2.5h5.5V8" /></svg
    ></a
  >
</p>

<style>
  p {
    display: flex;
    flex-wrap: wrap;
    gap: 0 12px;
    align-items: baseline;
    margin: 14px 0 0;
    color: var(--on-soft);
    font-size: 16px;
    line-height: 1.45;
  }

  a {
    padding: 10px 0;
    color: var(--on);
    text-decoration: underline;
    text-underline-offset: 0.2em;
    overflow-wrap: anywhere;
  }

  a:hover {
    text-decoration-thickness: 2px;
  }

  a:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 2px;
  }

  .leaving {
    cursor: progress;
  }

  /* The word joiner before it keeps it on the line of the last word */
  svg {
    display: inline;
    width: 0.7em;
    height: 0.7em;
    margin-left: 0.35em;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
  }
</style>
