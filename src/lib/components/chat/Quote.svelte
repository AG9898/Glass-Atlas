<script lang="ts">
  // The author's own words in an answer component. `--quote` sets the size, as in `20px/1.38`.
  let { text }: { text: string } = $props();
</script>

<blockquote>{text}</blockquote>

<style>
  blockquote {
    margin: 0;
    font: var(--quote-weight, 400) var(--quote, 20px/1.38) var(--his);
    letter-spacing: var(--quote-spacing, normal);
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }
</style>
