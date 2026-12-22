<script lang="ts">
  import { env } from '$env/dynamic/public';
  import '../app.css';
  import { page } from '$app/stores';
  import Footer from '$lib/components/Footer.svelte';
  import Nav from '$lib/components/Nav.svelte';

  let { children, data } = $props();

  const SITE_TITLE = 'Glass Atlas';
  const SITE_DESCRIPTION =
    'Glass Atlas is an editorial knowledge base of software notes, with grounded chat answers linked to published writing.';
  const configuredSiteUrl = env.PUBLIC_SITE_URL?.trim() || 'http://localhost:5173';
  const siteUrl = $derived(
    configuredSiteUrl.endsWith('/') ? configuredSiteUrl.slice(0, -1) : configuredSiteUrl,
  );

  // Admin keeps its own layout, so the footer is on public pages only
  const isAdmin = $derived(/^\/admin(\/|$)/.test($page.url.pathname));
</script>

<svelte:head>
  <title>{SITE_TITLE}</title>
  <meta name="description" content={SITE_DESCRIPTION} />
  <meta property="og:title" content={SITE_TITLE} />
  <meta property="og:description" content={SITE_DESCRIPTION} />
  <meta property="og:type" content="website" />
  <meta property="og:url" content={siteUrl} />
</svelte:head>

<Nav session={data.session} />

{@render children()}

{#if !isAdmin}
  <Footer signedIn={Boolean(data.session?.user)} />
{/if}
