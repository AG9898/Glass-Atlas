<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import { askInNewTab, isFramed } from '$lib/components/chat/arrival';
  import { conversation } from '$lib/components/chat/conversation.svelte';
  import QuestionBox from '$lib/components/chat/QuestionBox.svelte';
  import StorageNotice from '$lib/components/chat/StorageNotice.svelte';

  // Written out here instead of showing `$page.error.message`, which is meant for the logs.
  const missing = $derived($page.status === 404);
  const isNote = $derived($page.route.id === '/notes/[slug]');
  const title = $derived(
    missing ? `${isNote ? 'Note' : 'Page'} not found` : 'Something went wrong',
  );

  let box = $state<QuestionBox>();

  /** The answer arrives on the chat's own page. It is on its way before that page is. */
  function ask(question: string) {
    if (isFramed) {
      if (!askInNewTab(question)) conversation.draft = question;
      return;
    }
    void conversation.ask(question);
    void goto('/ask');
  }
</script>

<svelte:head>
  <title>{title} | Glass Atlas</title>
</svelte:head>

<main id="main" tabindex="-1" class="ga-text-page">
  <h1>{title}</h1>
  {#if missing}
    <p>There’s nothing at this address. The link may be wrong, or the {isNote ? 'note' : 'page'} is gone.</p>
    <div class="ask">
      <QuestionBox onask={ask} label="Ask the notes about it" bind:this={box} />
      <StorageNotice ondelete={() => box?.focus()} />
    </div>
  {:else}
    <p>This page couldn’t be loaded. Try again in a minute.</p>
  {/if}

  <div class="ga-text-page__actions">
    {#if !missing}
      <!-- A full load, which asks the server again even when the address is the same -->
      <a
        class="ga-btn ga-btn-md ga-btn-primary"
        href={$page.url.pathname + $page.url.search}
        data-sveltekit-reload>Try again</a
      >
    {/if}
    <a class={['ga-btn ga-btn-md', missing ? 'ga-btn-primary' : 'ga-btn-ghost']} href="/notes">See all notes</a>
  </div>
</main>

<style>
  .ask {
    margin-top: 28px;
    padding: 22px 24px 24px;
    background: var(--chat);
    color: var(--on);
  }
</style>
