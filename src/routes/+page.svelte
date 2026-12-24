<script module lang="ts">
  import type { HomePage } from '$lib/server/home-page';

  // The last notes this browser tab got, so that Back finds the page as tall as it was. Set in the
  // browser only: on the server every visitor would share it.
  let remembered: HomePage | undefined;
</script>

<script lang="ts">
  import { tick } from 'svelte';
  import ChatPane from '$lib/components/chat/ChatPane.svelte';
  import LinkedPanes from '$lib/components/LinkedPanes.svelte';
  import NoteColumns from '$lib/components/NoteColumns.svelte';
  import NoteHero from '$lib/components/NoteHero.svelte';
  import PageHead from '$lib/components/PageHead.svelte';
  import WhoWritesThis from '$lib/components/WhoWritesThis.svelte';
  import { chain } from '$lib/utils/note-panes';
  import { dateInWords, latestDateInWords, numberWord } from '$lib/utils/note-text';
  import { ABOUT_AUTHOR_ID, AUTHOR_DATA, siteUrl } from '$lib/utils/site';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let home = $state.raw(remembered);
  let failed = $state(false);

  // The notes come after the page itself (see +page.server.ts).
  $effect(() => {
    let isStale = false;
    void data.home
      .catch(() => null) // the connection broke off
      .then(async (loaded) => {
        if (isStale) return;
        const author = authorOnScreen();
        if (loaded) home = remembered = loaded;
        failed = !loaded;
        await tick();
        author?.scrollIntoView();
      });
    return () => {
      isStale = true;
    };
  });

  /** Someone who came for the last section stays there. The notes go above it, and not every browser holds on. */
  function authorOnScreen(): Element | undefined {
    if (location.hash !== `#${ABOUT_AUTHOR_ID}`) return;
    const section = document.getElementById(ABOUT_AUTHOR_ID);
    const { top = 0, bottom = 0 } = section?.getBoundingClientRect() ?? {};
    if (section && bottom > 0 && top < window.innerHeight) return section;
  }

  const latest = $derived(home?.latest ?? []);
  const connections = $derived(home?.connections ?? []);
  const inOrder = $derived(
    chain(
      latest.map(({ slug }) => slug),
      connections,
    ).flatMap((slug) => latest.find((note) => note.slug === slug) ?? []),
  );
</script>

<PageHead
  title="Notes on building software"
  description="I’m Aden Guo, and this is my blog. I write about building software and working with AI agents. Read the notes, or ask a question and get an answer from them."
  data={{ '@type': 'WebSite', name: 'Glass Atlas', url: `${siteUrl()}/`, author: AUTHOR_DATA }}
/>

<svelte:head>
  <!-- In another font the questions to try take more lines, and everything below them would jump -->
  <link
    rel="preload"
    href="/fonts/radio-canada-big-latin-wght-normal.woff2"
    as="font"
    type="font/woff2"
    crossorigin="anonymous"
  />
</svelte:head>

<main id="main" tabindex="-1">
  <h1>I’m Aden Guo, a developer who would rather show the work.</h1>
  <p class="intro">This is my blog. I write about building software and working with AI agents.</p>

  <div id="chat">
    <h2 class="sr">Chat</h2>
    <ChatPane hideLabel example={home ? home.example : failed ? null : 'loading'}>
      {#snippet beside(used, still)}
        <NoteColumns {latest} {connections} {used} {still} />
      {/snippet}
    </ChatPane>
  </div>

  <section aria-labelledby="latest-title">
    <div class="head">
      <h2 id="latest-title">
        <span class="wide">The latest note</span><span class="narrow">The notes</span>
      </h2>
      <a href="/notes">{home && home.count > 1 ? `All ${numberWord(home.count)} notes` : 'All notes'}</a>
    </div>

    {#if home && latest.length > 0}
      <div class="wide">
        <NoteHero note={latest[0]} linked={home.linked} tag="h3" href="/notes/{latest[0].slug}">
          <a class="ga-btn ga-btn-primary ga-btn-md read" href="/notes/{latest[0].slug}">Read the latest note</a>
        </NoteHero>
      </div>
      <div class="narrow stack">
        <LinkedPanes notes={inOrder} {connections} label="The latest notes">
          {#snippet pane({ slug, title, takeaway, publishedAt, minutes }, i)}
            <div class="note">
              <h3><a href="/notes/{slug}">{title}</a></h3>
              {#if i < 2 && takeaway}<p class="take">{takeaway}</p>{/if}
              <p class="facts">
                <span>{i === 0 ? latestDateInWords(publishedAt) : dateInWords(publishedAt)}</span>
                <span>{minutes} minute read</span>
              </p>
            </div>
          {/snippet}
        </LinkedPanes>
      </div>
    {:else if home}
      <p>No notes are published yet.</p>
    {:else if failed}
      <p>The notes couldn’t be loaded. <a href="/" data-sveltekit-reload>Try again</a></p>
    {:else}
      <noscript>
        <style>
          .loading {
            display: none;
          }
        </style>
        <p>This page needs JavaScript to show them. You can still <a href="/notes">read all notes</a>.</p>
      </noscript>
      <p class="loading" aria-busy="true">Loading the notes.</p>
    {/if}
  </section>

  <WhoWritesThis />
</main>

<style>
  main {
    max-width: 1520px;
    margin: 0 auto;
    padding: 0 var(--gut);
  }

  h1 {
    margin: 4px 0 0;
    font-size: 38px;
  }

  h2,
  h3,
  p {
    margin: 0;
  }

  .intro {
    margin: 14px 0 26px;
    color: var(--soft);
    font: 400 20px/1.45 var(--his);
  }

  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  section {
    margin-top: 92px;
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px 24px;
    margin-bottom: 22px;
  }

  h2 {
    font-size: 40px;
  }

  h3 a,
  p a,
  .head a {
    color: inherit;
    text-decoration: underline;
  }

  .head a {
    padding: 10px 0;
  }

  .read {
    margin-top: 20px;
  }

  /* About as tall as the notes, so that a reload can go back to the right place */
  .loading {
    min-height: 500px;
  }

  .note {
    padding: 18px 20px 20px;
  }

  h3 {
    font-size: 25px;
    overflow-wrap: anywhere;
  }

  h3 a {
    text-decoration: none;
  }

  h3 a:hover {
    text-decoration: underline;
  }

  .take {
    margin-top: 8px;
    font: 400 17px/1.45 var(--his);
    overflow-wrap: break-word;
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 20px;
    margin-top: 8px;
    font-size: 16px;
  }

  /* Notes at both sides of the chat, and one large below it */
  @media (min-width: 1240px) {
    #chat {
      --side: 212px;
      --gap: 22px;
      padding: 0 calc(var(--side) + var(--gap));
    }

    .narrow {
      display: none;
    }
  }

  @media (max-width: 1239px) {
    .wide {
      display: none;
    }

    .loading {
      min-height: 1300px;
    }
  }

  @media (max-width: 899px) {
    h1 {
      margin-top: 10px;
      font-size: 31px;
    }

    .intro {
      margin: 12px 0 20px;
      font-size: 18px;
    }

    h2 {
      font-size: 32px;
    }

    section {
      margin-top: 60px;
    }

    /* From edge to edge */
    #chat {
      margin-inline: calc(-1 * var(--gut));
    }
  }
</style>
