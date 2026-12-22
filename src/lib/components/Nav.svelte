<script lang="ts">
  import { page } from '$app/stores';
  import { canUseSpatialMotion } from '$lib/motion';

  // Auth session passed from layout data
  let { session = null }: { session?: { user?: { name?: string | null; email?: string | null; image?: string | null } | null } | null } = $props();

  // PUBLIC-09B adds Ask between these two, with its page.
  const LINKS = [
    { href: '/', label: 'Home' },
    { href: '/notes', label: 'Notes' },
  ];

  // Root element ref: measured into --ga-nav-height, which /node-view uses to size its
  // graph. Remove both with that page (PUBLIC-08C).
  let navRoot: HTMLElement | null = $state(null);

  $effect(() => {
    if (!navRoot) return;

    const setNavHeightVar = () => {
      document.documentElement.style.setProperty('--ga-nav-height', `${navRoot!.offsetHeight}px`);
    };

    setNavHeightVar();
    const observer = new ResizeObserver(setNavHeightVar);
    observer.observe(navRoot);

    return () => observer.disconnect();
  });

  // src/app.html has put .light or .dark on <html> before first paint. That class is
  // the only record of the theme, here and in the switch's label.
  function switchTheme() {
    const root = document.documentElement;
    const next = root.classList.contains('dark') ? 'light' : 'dark';
    root.classList.remove('light', 'dark');
    root.classList.add(next);
    try {
      localStorage.setItem('ga-theme', next);
    } catch {
      // Storage is blocked: the choice still applies until the next full load.
    }
  }

  // Wipes the new theme in left-to-right via the View Transitions API (see the
  // ::view-transition-* rules in app.css),
  // instead of an instant color swap. Falls back to an instant swap when the API is
  // unsupported or reduced motion is preferred; app.css also force-disables the
  // animation under prefers-reduced-motion as a defense-in-depth backstop.
  function toggleTheme() {
    if (typeof document.startViewTransition === 'function' && canUseSpatialMotion(window)) {
      // A second press skips the running wipe, which rejects `ready`. The theme still switches.
      document.startViewTransition(switchTheme).ready.catch(() => {});
    } else {
      switchTheme();
    }
  }

  let pathname: string = $derived($page.url.pathname);

  // "page" on the page itself, "true" on pages inside it, such as a note under Notes.
  function current(href: string): 'page' | 'true' | undefined {
    if (pathname === href) return 'page';
    return href !== '/' && pathname.startsWith(`${href}/`) ? 'true' : undefined;
  }
</script>

<a class="ga-skip" href="#main">Skip to content</a>

<header class="ga-nav" bind:this={navRoot}>
  <a href="/" class="ga-nav__brand"><i aria-hidden="true"></i>Glass Atlas</a>

  <nav class="ga-nav__links" aria-label="Main">
    {#each LINKS as { href, label } (href)}
      <a {href} class="ga-nav__item" aria-current={current(href)}>{label}</a>
    {/each}
  </nav>

  <div class="ga-nav__tools">
    {#if session?.user}
      <a href="/admin" class="ga-nav__item" aria-current={current('/admin')}>Admin</a>
      <form method="POST" action="/auth/signout" class="ga-nav__auth-form">
        <button type="submit" class="ga-nav__item">Sign out</button>
      </form>
    {/if}

    <!-- Both names are rendered and the theme class shows one, so it is right before
         any script has loaded. -->
    <button type="button" class="ga-nav__item" onclick={toggleTheme}>
      <span class="to-dark"><span aria-hidden="true">Dark</span><span class="sr">Switch to dark mode</span></span>
      <span class="to-light"><span aria-hidden="true">Light</span><span class="sr">Switch to light mode</span></span>
    </button>
  </div>
</header>

<style>
  .ga-skip {
    position: absolute;
    left: -999px;
    z-index: 20;
    padding: 12px 18px;
    background: var(--ink);
    color: var(--page);
  }

  .ga-skip:focus {
    left: 12px;
    top: 12px;
  }

  /* When the row is too narrow, as on a phone when signed in, the tools move to a
     second row. */
  .ga-nav {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 34px;
    max-width: 1520px;
    min-height: 76px;
    margin: 0 auto;
    padding: 0 var(--gut);
  }

  .ga-nav__brand {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    color: inherit;
    font: 700 23px/1 var(--his);
    letter-spacing: -0.01em;
    text-decoration: none;
    white-space: nowrap;
  }

  /* The mark: two panes that overlap */
  .ga-nav__brand i {
    position: relative;
    width: 38px;
    height: 28px;
  }

  .ga-nav__brand i::before,
  .ga-nav__brand i::after {
    content: '';
    position: absolute;
    width: 24px;
    height: 20px;
  }

  .ga-nav__brand i::before {
    left: 0;
    top: 0;
    background: var(--topic-amber);
  }

  .ga-nav__brand i::after {
    right: 0;
    bottom: 0;
    background: var(--topic-blue);
  }

  .ga-nav__links,
  .ga-nav__tools {
    display: flex;
    gap: 26px;
  }

  .ga-nav__tools {
    margin-left: auto;
  }

  .ga-nav__auth-form {
    display: contents;
  }

  .ga-nav__item {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
    cursor: pointer;
  }

  .ga-nav__item:hover {
    text-decoration: underline;
  }

  .ga-nav__item[aria-current] {
    text-decoration: underline;
    text-decoration-thickness: 3px;
    text-underline-offset: 0.4em;
  }

  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .to-light,
  :global(:root.dark) .to-dark {
    display: none;
  }

  :global(:root.dark) .to-light {
    display: inline;
  }

  @media (max-width: 899px) {
    .ga-nav {
      column-gap: 22px;
      min-height: 64px;
    }

    .ga-nav__brand {
      font-size: 21px;
    }

    .ga-nav__brand i {
      width: 32px;
    }

    .ga-nav__links,
    .ga-nav__tools {
      gap: 20px;
    }
  }

  @media (max-width: 420px) {
    .ga-nav {
      column-gap: 16px;
    }

    .ga-nav__links,
    .ga-nav__tools {
      gap: 15px;
    }

    .ga-nav__item {
      font-size: 16px;
    }

    .ga-nav__brand {
      gap: 8px;
      font-size: 19px;
    }
  }
</style>
