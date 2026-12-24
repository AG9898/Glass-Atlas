<script lang="ts">
  import { env } from '$env/dynamic/public';
  import '../app.css';
  import { page } from '$app/stores';
  import Footer from '$lib/components/Footer.svelte';
  import Nav from '$lib/components/Nav.svelte';

  let { children, data } = $props();

  const configuredSiteUrl = env.PUBLIC_SITE_URL?.trim() || 'http://localhost:5173';
  const siteUrl = $derived(
    configuredSiteUrl.endsWith('/') ? configuredSiteUrl.slice(0, -1) : configuredSiteUrl,
  );

  // Admin keeps its own layout, so the footer is on public pages only
  const isAdmin = $derived(/^\/admin(\/|$)/.test($page.url.pathname));
</script>

<svelte:head>
  <meta property="og:site_name" content="Glass Atlas" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="{siteUrl}{$page.url.pathname}" />
</svelte:head>

<Nav session={data.session} />

{@render children()}

{#if !isAdmin}
  <Footer signedIn={Boolean(data.session?.user)} />
{/if}
