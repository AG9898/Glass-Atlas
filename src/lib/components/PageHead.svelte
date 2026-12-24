<script lang="ts">
  // What search engines and link previews get of a public page. Each page has exactly one. What is the
  // same on every page, such as `og:url` and the author, is in +layout.svelte.
  import { AUTHOR } from '$lib/utils/site';

  type Props = {
    title: string;
    description: string;
    /** What the page is, in the words of schema.org, for search engines. */
    data?: { '@type': string } & Record<string, unknown>;
  };

  let { title, description, data }: Props = $props();

  const dataTag = $derived.by(() => {
    if (!data) return '';
    // No "<" stays, because a title could close the tag
    const json = JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c');
    const tag = 'script'; // written out, it would end this one
    return `<${tag} type="application/ld+json">${json}</${tag}>`;
  });
</script>

<svelte:head>
  <title>{title} | Glass Atlas by {AUTHOR.name}</title>
  <meta name="description" content={description} />
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html dataTag}
</svelte:head>
