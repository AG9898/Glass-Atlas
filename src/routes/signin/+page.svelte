<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/stores';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  let signInForm: HTMLFormElement | undefined;

  const error = $derived($page.url.searchParams.get('error'));

  onMount(() => {
    // If Auth.js bounced back with an error, keep the page interactive and
    // avoid an automatic retry loop.
    const error = new URLSearchParams(window.location.search).get('error');
    if (error) {
      return;
    }

    signInForm?.requestSubmit();
  });
</script>

<svelte:head>
  <title>Sign in | Glass Atlas</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main id="main" tabindex="-1" class="ga-text-page">
  <h1>Sign in</h1>
  <p>This is for the author, to write and edit notes. You don’t need it to read the notes or use the chat.</p>
  {#if error}
    <p class="error" role="alert">
      {error === 'AccessDenied' ? 'That GitHub account can’t sign in here.' : 'Signing in didn’t work. Try again.'}
    </p>
  {/if}

  <form method="POST" bind:this={signInForm}>
    <!--
      providerId tells the Auth.js SvelteKitAuth action which provider to use.
      redirectTo is forwarded to Auth.js as the post-sign-in destination.
      Auth.js reads these fields from FormData in its signIn action wrapper.
    -->
    <input type="hidden" name="providerId" value="github" />
    <input type="hidden" name="redirectTo" value={data.callbackUrl} />
    <button type="submit" class="ga-btn ga-btn-md ga-btn-primary">Sign in with GitHub</button>
  </form>
</main>

<style>
  .error {
    color: var(--color-error);
    font-weight: 600;
  }

  form {
    margin-top: 30px;
  }
</style>
