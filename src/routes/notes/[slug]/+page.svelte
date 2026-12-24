<script lang="ts">
  import NoteDetail from '$lib/components/NoteDetail.svelte';
  import PageHead from '$lib/components/PageHead.svelte';
  import { AUTHOR_DATA, siteUrl } from '$lib/utils/site';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  const description = $derived(data.note.takeaway || data.note.title);
</script>

<PageHead
  title={data.note.title}
  {description}
  data={{
    '@type': 'BlogPosting',
    headline: data.note.title,
    description,
    datePublished: data.note.publishedAt?.toISOString(),
    url: `${siteUrl()}/notes/${data.note.slug}`,
    author: AUTHOR_DATA,
  }}
/>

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
