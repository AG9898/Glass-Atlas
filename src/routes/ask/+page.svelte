<script lang="ts">
  import FullChat from '$lib/components/chat/FullChat.svelte';
  import PageHead from '$lib/components/PageHead.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<PageHead
  title="Ask the notes"
  description="Ask a question about building software and get an answer from my notes, with links to the ones it used."
/>

<svelte:head>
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
