<script lang="ts">
  import NoteDetail from '$lib/components/NoteDetail.svelte';
  import PageHead from '$lib/components/PageHead.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<PageHead title={data.note.title} description={data.note.takeaway || data.note.title} />

<svelte:head>
  <!-- In another font a long title takes more lines, and everything below it would jump -->
  <link
    rel="preload"
    href="/fonts/wittgenstein-latin-wght-normal.woff2"
    as="font"
    type="font/woff2"
    crossorigin="anonymous"
  />
</svelte:head>

<NoteDetail
  note={data.note}
  bodyHtml={data.bodyHtml}
  repeatsTitle={data.repeatsTitle}
  contents={data.contents}
  linked={data.linked}
  similar={data.similar}
  withChat
/>
