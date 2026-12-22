<script lang="ts">
  import { page } from '$app/stores';

  let { signedIn = false }: { signedIn?: boolean } = $props();

  // Node view stays here until the Notes map replaces it (PUBLIC-08C).
  let links = $derived([
    { href: '/how-it-works', label: 'How it works' },
    { href: '/node-view', label: 'Node view' },
    ...(signedIn ? [] : [{ href: '/signin', label: 'Sign in' }]),
  ]);
</script>

<footer class="ga-foot">
  <nav class="ga-foot__links" aria-label="Footer">
    {#each links as { href, label } (href)}
      <a {href} aria-current={$page.url.pathname === href ? 'page' : undefined}>{label}</a>
    {/each}
  </nav>
</footer>

<style>
  .ga-foot {
    max-width: 1520px;
    margin: 110px auto 0;
    padding: 0 var(--gut);
  }

  .ga-foot__links {
    display: flex;
    flex-wrap: wrap;
    gap: 0 28px;
    padding: 16px 0 30px;
    border-top: 1px solid var(--line);
    font-size: 16px;
  }

  .ga-foot a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--ink);
    text-decoration-line: underline;
  }

  .ga-foot a[aria-current] {
    text-decoration-thickness: 3px;
    text-underline-offset: 0.4em;
  }

  @media (max-width: 899px) {
    .ga-foot {
      margin-top: 70px;
    }
  }
</style>
