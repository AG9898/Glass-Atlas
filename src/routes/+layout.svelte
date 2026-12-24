<script lang="ts">
  import '../app.css';
  import { page } from '$app/stores';
  import Footer from '$lib/components/Footer.svelte';
  import Nav from '$lib/components/Nav.svelte';
  import { AUTHOR, siteUrl } from '$lib/utils/site';

  let { children, data } = $props();

  // Admin keeps its own layout, so the footer is on public pages only
  const isAdmin = $derived(/^\/admin(\/|$)/.test($page.url.pathname));
</script>

<svelte:head>
  <meta name="author" content={AUTHOR.name} />
  <meta property="og:site_name" content="Glass Atlas by {AUTHOR.name}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="{siteUrl()}{$page.url.pathname}" />
</svelte:head>

<Nav session={data.session} />

{@render children()}

{#if !isAdmin}
  <Footer signedIn={Boolean(data.session?.user)} />
{/if}
