<script lang="ts">
  import FullChat from '$lib/components/chat/FullChat.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>Ask the notes | Glass Atlas</title>
  <meta
    name="description"
    content="Ask a question about building software and get an answer from the notes on Glass Atlas, with links to the ones it used."
  />
  <!-- As on home: the text would jump when this font replaces another -->
  <link
    rel="preload"
    href="/fonts/radio-canada-big-latin-wght-normal.woff2"
    as="font"
    type="font/woff2"
    crossorigin="anonymous"
  />
</svelte:head>

<main id="main" tabindex="-1">
  <FullChat mayHaveChat={data.mayHaveChat} />
</main>

<style>
  main {
    max-width: 1520px;
    margin: 0 auto;
    padding: 0 var(--gut);
  }

  /* From edge to edge */
  @media (max-width: 899px) {
    main {
      padding: 0;
    }
  }
</style>
