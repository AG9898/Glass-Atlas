<script lang="ts">
  import { untrack } from 'svelte';
  import { browser } from '$app/environment';
  import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
  import { page } from '$app/stores';
  import NotePane from '$lib/components/NotePane.svelte';
  import NotePicture from '$lib/components/NotePicture.svelte';
  import PageHead from '$lib/components/PageHead.svelte';
  import PaneMap from '$lib/components/PaneMap.svelte';
  import { topicTint } from '$lib/utils/note-panes';
  import { categoryLabel } from '$lib/utils/note-taxonomy';
  import { numberWord, splitMatches } from '$lib/utils/note-text';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  type Filters = { topic: string; q: string; sort: string };

  // What the two fields hold. The URL is the record: `data` follows it, and so do these.
  let q = $state(untrack(() => data.q));
  let sort = $state<string>(untrack(() => data.sort));

  let searchInput: HTMLInputElement;
  let topicList: HTMLElement;
  let target = '';
  let isFirstList = $state(true);

  // Read before Svelte takes over the server's HTML, so an order chosen on a slow connection isn't lost.
  const earlySort = browser ? document.querySelector<HTMLSelectElement>('#sort')?.value : undefined;

  function pathFor(filters: Filters, note = ''): string {
    const params = new URLSearchParams();
    if (filters.topic) params.set('topic', filters.topic);
    if (filters.q.trim()) params.set('q', filters.q.trim());
    if (filters.sort !== 'newest') params.set('sort', filters.sort);
    if (note) params.set('note', note);
    const query = params.toString();
    return query ? `/notes?${query}` : '/notes';
  }

  async function applyFields(): Promise<void> {
    const path = pathFor({ topic: data.topic, q, sort });
    // Pressing Enter sends both a change and a submit
    if (path === target || path === pathFor(data)) return;
    target = path;
    await goto(path, { keepFocus: true });
    if (target === path) target = '';
  }

  // --- The map: one note and the notes it links with. The URL holds which, as ?note= and #map ---

  const onMap = $derived(browser && $page.url.hash === '#map' && data.all.length > 0);
  const noteInUrl = $derived($page.url.searchParams.get('note'));
  const chosen = $derived(
    data.all.find(({ slug }) => slug === noteInUrl) ??
      data.all.reduce(
        (most, note) => (note.linkedCategories.length > most.linkedCategories.length ? note : most),
        data.all[0],
      ),
  );
  const linked = $derived(
    data.all.filter(({ slug }) =>
      data.connections.some(
        ({ sourceSlug, targetSlug }) =>
          (sourceSlug === chosen.slug && targetSlug === slug) ||
          (targetSlug === chosen.slug && sourceSlug === slug),
      ),
    ),
  );

  let lastChosen = $state(''); // so that going to the list and back keeps the note
  let chosenHeading = $state<HTMLElement>();
  let others = $state<HTMLElement>();

  function mapLink(slug: string) {
    return {
      href: `${pathFor(data, slug)}#map`,
      'data-sveltekit-noscroll': true,
      'data-sveltekit-keepfocus': true,
    } as const;
  }

  /** From the list, focus stays where it is unless the chosen note is out of sight, as on a phone. */
  function goToChosen(): void {
    if (!chosenHeading) return;
    const { top } = chosenHeading.getBoundingClientRect();
    const isInView = top >= 0 && top < window.innerHeight;
    if (isInView && others?.contains(document.activeElement)) return;
    chosenHeading.focus({ preventScroll: true });
    if (!isInView) chosenHeading.scrollIntoView();
  }

  beforeNavigate(({ from, to }) => {
    if (from?.route.id === to?.route.id) isFirstList = false;
  });

  afterNavigate(({ type, from }) => {
    lastChosen = noteInUrl ?? lastChosen;
    if (type === 'link' && onMap && from?.url.hash === '#map') goToChosen();

    const isTyping = document.activeElement === searchInput;
    if (type === 'enter') {
      if (earlySort) sort = earlySort;
      if (!isTyping) void applyFields();
    } else {
      if (!isTyping || type === 'popstate') q = data.q;
      sort = data.sort;
    }
    // On a phone the topics are one long row: bring the chosen one into it
    const chosen = topicList.querySelector('[aria-current]')?.getBoundingClientRect();
    const row = topicList.getBoundingClientRect();
    if (chosen && (chosen.right > row.right || chosen.left < row.left)) {
      topicList.scrollLeft += chosen.left - row.left - 40;
    }

    if ($page.url.searchParams.get('focus') === 'search') searchInput.focus();
  });

  const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' });

  const inTopic = $derived(data.topic ? ` in ${categoryLabel(data.topic)}` : '');
  const count = $derived.by(() => {
    const words = numberWord(data.notes.length);
    const notes = data.notes.length === 1 ? 'note' : 'notes';
    const search = data.q ? ` with “${data.q}”` : '';
    return `${words.charAt(0).toUpperCase()}${words.slice(1)} ${notes}${search}${inTopic}`;
  });

  function meets(links: number): string {
    if (links === 0) return 'Stands alone';
    return `Meets ${numberWord(links)} ${links === 1 ? 'other note' : 'others'}`;
  }
</script>

<PageHead
  title={onMap ? `${chosen.title} on the notes map` : 'Notes'}
  description="All my notes, about engineering, architecture and practice. Search by title or tag, or choose a topic."
/>

<svelte:head>
  <!-- The server can't see the hash, and :target only works once the whole page is in. Without this the
       list shows for a moment before the map. -->
  <script>
    if (location.hash === '#map') document.documentElement.classList.add('opens-map');
  </script>
</svelte:head>

{#snippet marked(text: string)}
  {#each splitMatches(text, data.q) as part, i (i)}{#if part.hit}<mark>{part.text}</mark
      >{:else}{part.text}{/if}{/each}
{/snippet}

{#snippet topicLink(topic: string, label: string, total: number)}
  <li>
    <a
      class="choice"
      href={pathFor({ topic, q, sort })}
      aria-current={data.topic === topic ? 'true' : undefined}
      data-sveltekit-keepfocus
    >
      {#if topic}<i style:--g={topicTint(topic)}></i>{/if}
      <b>{label}</b>
      <span class="total">{total}<span class="sr">{total === 1 ? ' note' : ' notes'}</span></span>
    </a>
  </li>
{/snippet}

{#snippet date(value: Date | null)}
  {#if value}
    <time datetime={value.toISOString()}>{dateFormat.format(value)}</time>
  {:else}
    <span>No date recorded</span>
  {/if}
{/snippet}

<!-- Until Svelte runs, `opens-map` shows the map, or without scripts CSS does when #map is the target -->
<main id="main" tabindex="-1" class={['index', onMap && 'on-map', !browser && 'no-scripts']}>
  <div class="side">
    <h1>Notes</h1>
    {#if data.all.length > 0}
      <nav class="views" aria-label="Show notes as">
        <a
          class="to-list"
          href={pathFor(data)}
          aria-current={onMap ? undefined : 'true'}
          data-sveltekit-keepfocus>List</a
        >
        <a
          class="to-map"
          href="{pathFor(data, lastChosen)}#map"
          aria-current={onMap ? 'true' : undefined}
          data-sveltekit-keepfocus>Map</a
        >
      </nav>
    {/if}

    <!-- A plain form and links, so the filters work without scripts too -->
    <form
      action="/notes"
      autocomplete="off"
      onsubmit={(event) => {
        event.preventDefault();
        void applyFields();
      }}
    >
      <label class="label" for="find">Search titles and tags</label>
      <div class="field">
        <input
          id="find"
          name="q"
          type="search"
          placeholder="Try “agent”"
          bind:value={q}
          bind:this={searchInput}
          onchange={applyFields}
        />
        <button type="submit">Search</button>
      </div>

      {#if data.topic}<input type="hidden" name="topic" value={data.topic} />{/if}
      <p class="label topics-label" id="topics-label">Topic</p>
      <ul class="topics" aria-labelledby="topics-label" bind:this={topicList}>
        {@render topicLink('', 'All', data.all.length)}
        {#each data.topics as { category, count: total } (category)}
          {@render topicLink(category, categoryLabel(category), total)}
        {/each}
      </ul>

      <label class="label" for="sort">Order</label>
      <div class="field">
        <select id="sort" name="sort" bind:value={sort} onchange={applyFields}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
        <noscript><button type="submit">Apply</button></noscript>
      </div>
    </form>
  </div>

  <div class="results">
    <p class="count" role="status">{count}</p>

    {#if data.notes.length > 0}
      <ol>
        {#each data.notes as note (note.slug)}
          <li class="row">
            <!-- The facts below the title say in words what the picture shows -->
            <a class="picture-link" href="/notes/{note.slug}" tabindex="-1" aria-hidden="true">
              <NotePicture
                category={note.category}
                words={note.words}
                linkedCategories={note.linkedCategories}
                moves={isFirstList}
              />
            </a>
            <div>
              <h2><a href="/notes/{note.slug}">{@render marked(note.title)}</a></h2>
              {#if note.takeaway}<p class="take">{note.takeaway}</p>{/if}
              <p class="facts">
                {@render date(note.publishedAt)}
                <span>{note.minutes} minute read</span>
                {#if note.category}<span>{categoryLabel(note.category)}</span>{/if}
                <span>{meets(note.linkedCategories.length)}</span>
                {#if note.foundByTag}<span>Tagged {@render marked(note.foundByTag)}</span>{/if}
              </p>
            </div>
          </li>
        {/each}
      </ol>
    {:else if data.all.length === 0}
      <p class="none">Nothing has been published yet.</p>
    {:else}
      <p class="none">
        {#if data.q}
          No note{inTopic} has “{data.q}” in its title or tags.
        {:else}
          There are no notes{inTopic} yet.
        {/if}
      </p>
      <a class="ga-btn ga-btn-md ga-btn-primary" href={pathFor({ topic: '', q: '', sort: data.sort })}>
        {data.all.length === 1 ? 'Show the only note' : `Show all ${numberWord(data.all.length)} notes`}
      </a>
    {/if}
  </div>

  {#if chosen}
    <section id="map" class="map" aria-labelledby="chosen-note">
      <div class="chosen">
        <h2 id="chosen-note" tabindex="-1" bind:this={chosenHeading}>{chosen.title}</h2>
        {#if chosen.takeaway}<p class="take">{chosen.takeaway}</p>{/if}
        <p class="facts">
          {@render date(chosen.publishedAt)}
          <span>{chosen.minutes} minute read</span>
          <span>{meets(linked.length)}</span>
        </p>
        <a class="ga-btn ga-btn-md ga-btn-primary" href="/notes/{chosen.slug}">Read this note</a>
      </div>
      {#if linked.length > 0}
        <PaneMap
          notes={[chosen, ...linked]}
          connections={data.connections}
          chosen={chosen.slug}
          titleLink={(slug) =>
            slug === chosen.slug ? { href: `/notes/${slug}` } : mapLink(slug)}
        />
      {:else}
        <NotePane category={chosen.category} class="alone">
          <p>No other note links with this one yet.</p>
        </NotePane>
      {/if}
    </section>

    <nav class="others" aria-labelledby="start-from" bind:this={others}>
      <p class="label" id="start-from">Start from any note</p>
      <ul>
        {#each data.all as { slug, title, category } (slug)}
          <li>
            <a class="choice" {...mapLink(slug)} aria-current={slug === chosen.slug ? 'true' : undefined}>
              <i style:--g={topicTint(category)}></i>
              <b>{title}</b>
            </a>
          </li>
        {/each}
      </ul>
    </nav>
  {/if}
</main>

<style>
  .index {
    display: grid;
    grid-template: auto 1fr / 270px minmax(0, 1fr);
    gap: 0 86px;
    max-width: 1520px;
    margin: 0 auto;
    padding: 36px var(--gut) 0;
  }

  .side,
  .results,
  .map {
    grid-row: 1 / span 2;
  }

  .results,
  .map {
    grid-column: 2;
  }

  /* The map comes before the other notes in the page, as it does on a phone */
  .others {
    grid-area: 2 / 1;
  }

  .map,
  .others {
    display: none;
  }

  /* Showing the map */
  .index:is(.on-map, .no-scripts:has(#map:target), :global(.opens-map) .no-scripts) {
    .results,
    form {
      display: none;
    }

    .map,
    .others {
      display: block;
    }

    .side {
      grid-row: 1;
    }

    .to-list {
      background: none;
      color: inherit;
      font-weight: 500;
    }

    .to-map {
      background: var(--ink);
      color: var(--page);
      font-weight: 600;
    }
  }

  /* Stays in view beside a long list. Scrolls inside itself when the window is shorter than it is;
     the padding keeps the focus rings from being cut off. */
  .side,
  .others {
    position: sticky;
    top: 14px;
    align-self: start;
    max-height: calc(100dvh - 28px);
    margin: -10px;
    padding: 10px;
    overflow-y: auto;
    scrollbar-width: thin;
  }

  h1 {
    margin: 0 0 20px;
    font-size: 76px;
    letter-spacing: -0.035em;
  }

  .views {
    display: flex;
    width: fit-content;
    margin-bottom: 26px;
    border: 1px solid var(--ink);
  }

  .views a {
    display: grid;
    place-items: center;
    min-width: 76px;
    min-height: 44px;
    padding: 0 16px;
    color: inherit;
    font-weight: 500;
    text-decoration: none;
  }

  .views a:hover {
    text-decoration: underline;
  }

  .views .to-list {
    background: var(--ink);
    color: var(--page);
    font-weight: 600;
  }

  .label {
    display: block;
    margin: 0 0 4px;
    color: var(--soft);
    font-size: 16px;
  }

  .field {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 30px;
    border-bottom: 3px solid var(--ink);
  }

  .field:has(input:focus-visible, select:focus-visible) {
    outline: 3px solid var(--ink);
    outline-offset: 6px;
  }

  .field input,
  .field select {
    flex: 1;
    min-width: 0;
    height: 46px;
    padding: 0;
    border: 0;
    outline: none;
    background: var(--page);
    color: var(--ink);
    font: 400 18px var(--site);
  }

  .field select {
    font-weight: 500;
  }

  .field button {
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: 600 16px var(--site);
    cursor: pointer;
  }

  .field button:hover {
    text-decoration: underline;
  }

  .topics,
  .others ul {
    margin: 0 0 28px;
    padding: 0;
    list-style: none;
  }

  /* Positioned, so the hidden words inside stay in the scrolling row on a phone */
  .choice {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding-right: 12px;
    color: inherit;
    font-weight: 500;
    text-decoration: none;
  }

  .choice i {
    flex: none;
    width: 26px;
    height: 20px;
    background: var(--g);
  }

  .choice b {
    font-weight: inherit;
  }

  .choice:hover b {
    text-decoration: underline;
  }

  .total {
    margin-left: auto;
    color: var(--soft);
  }

  .choice[aria-current] {
    padding-left: 12px;
    background: var(--ink);
    color: var(--page);
  }

  .choice[aria-current] .total {
    color: inherit;
  }

  /* The tint is glass, so it needs the page behind it to keep its colour */
  .choice[aria-current] i {
    position: relative;
    z-index: 0;
    background: var(--page);
  }

  .choice[aria-current] i::after {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--g);
  }

  .count {
    min-height: 44px;
    margin: 0;
    padding-top: 10px;
    color: var(--soft);
    font-size: 16px;
    overflow-wrap: anywhere;
  }

  ol {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0 44px;
    align-items: center;
    padding: 20px 0 34px;
  }

  .picture-link {
    display: block;
  }

  h2 {
    margin: 0;
    font-size: 37px;
    overflow-wrap: break-word;
  }

  h2 a {
    color: inherit;
    text-decoration: none;
  }

  h2 a:hover {
    text-decoration: underline;
  }

  /* One flat colour, drawn as an image so that it can be shorter than the font's tall line box and
     stay off the lines above and below */
  mark {
    padding: 0 0.06em;
    background: linear-gradient(var(--topic-amber) 0 0) center / 100% 82% no-repeat;
    color: var(--ink);
  }

  .take {
    max-width: 37em;
    margin: 10px 0 0;
    font: 400 19px/1.5 var(--his);
    overflow-wrap: break-word;
    text-wrap: pretty;
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 20px;
    margin: 12px 0 0;
    color: var(--soft);
    font-size: 16px;
  }

  /* The big scroll margin keeps the page at the top when #map is opened */
  .map {
    max-width: 900px;
    scroll-margin-top: 100vh;
  }

  .chosen {
    min-height: 236px;
    margin-bottom: 22px;
  }

  .chosen h2 {
    font-size: 44px;
    outline: none;
    scroll-margin-top: 14px;
  }

  .chosen .take {
    max-width: 36em;
    font-size: 20px;
    line-height: 1.48;
  }

  .chosen .ga-btn {
    margin-top: 18px;
  }

  .map :global(.alone) {
    min-height: 180px;
    padding: 28px;
    font: 19px/1.4 var(--his);
  }

  .map :global(.alone p) {
    margin: 0;
  }

  .others .choice {
    padding: 6px 10px 6px 0;
    line-height: 1.25;
  }

  .others b {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .others .choice[aria-current] {
    padding-left: 10px;
  }

  .none {
    max-width: 34em;
    margin: 20px 0 16px;
    font-size: 20px;
    overflow-wrap: anywhere;
  }

  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* Just wide enough for two columns: a smaller picture leaves room for the titles */
  @media (min-width: 900px) and (max-width: 1023px) {
    .index {
      column-gap: 48px;
    }

    .row {
      column-gap: 28px;
    }

    .picture-link {
      --u: 0.76px;
    }
  }

  @media (max-width: 899px) {
    .index {
      display: block;
      padding-top: 14px;
    }

    .side,
    .others {
      position: static;
      max-height: none;
      margin: 0;
      padding: 0;
      overflow: visible;
    }

    h1 {
      margin-bottom: 18px;
      font-size: 52px;
    }

    .views {
      margin-bottom: 24px;
    }

    .field {
      margin-bottom: 20px;
    }

    .topics-label {
      position: absolute;
      clip-path: inset(50%);
    }

    /* One row that scrolls sideways; the block padding is room for the focus rings */
    .topics {
      display: flex;
      gap: 6px;
      margin: -8px calc(-1 * var(--gut)) 12px;
      padding: 8px var(--gut);
      overflow-x: auto;
      scrollbar-width: none;
    }

    .topics li {
      flex: none;
    }

    .topics .choice {
      gap: 8px;
      padding: 0 12px;
      border: 1px solid var(--line);
      white-space: nowrap;
    }

    .topics .choice i {
      width: 18px;
      height: 14px;
    }

    .row {
      display: block;
      padding: 14px 0 34px;
    }

    /* The note's own pane lines up with the text */
    .picture-link {
      --u: 0.76px;
      width: fit-content;
      margin: 0 0 14px calc(-36 * var(--u));
    }

    h2 {
      font-size: 30px;
    }

    .chosen {
      min-height: 0;
    }

    .chosen h2 {
      font-size: 32px;
    }

    .take,
    .chosen .take {
      font-size: 18px;
    }

    .others {
      margin-top: 40px;
    }
  }
</style>
