<script lang="ts">
  import { page } from '$app/stores';

  // Written out here instead of showing `$page.error.message`, which is meant for the logs.
  const missing = $derived($page.status === 404);
  const isNote = $derived($page.route.id === '/notes/[slug]');
  const title = $derived(
    missing ? `${isNote ? 'Note' : 'Page'} not found` : 'Something went wrong',
  );
</script>

<svelte:head>
  <title>{title} | Glass Atlas</title>
</svelte:head>

<main id="main" tabindex="-1" class="ga-text-page">
  <h1>{title}</h1>
  {#if missing}
    <p>There’s nothing at this address. The link may be wrong, or the {isNote ? 'note' : 'page'} is gone.</p>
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
    {#if missing}
      <a class="ga-btn ga-btn-md ga-btn-ghost" href="/">Ask the chat</a>
    {/if}
  </div>
</main>
