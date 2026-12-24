<script lang="ts">
  // What search engines and link previews get of a public page. Each page has exactly one.
  // `og:url` and `og:type`, the same on every page, are in +layout.svelte.
  type Props = { title: string; description: string };

  let { title, description }: Props = $props();
</script>

<svelte:head>
  <title>{title} | Glass Atlas</title>
  <meta name="description" content={description} />
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
</svelte:head>
