<script lang="ts">
  import NoteDetail from '$lib/components/NoteDetail.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>Preview {data.note.title} | Glass Atlas Admin</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<NoteDetail
  note={data.note}
  bodyHtml={data.bodyHtml}
  repeatsTitle={data.repeatsTitle}
  contents={data.contents}
  linked={data.linked}
  similar={data.similar}
/>
