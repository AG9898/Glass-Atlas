<script lang="ts">
  // The note page, shared by /notes/[slug] and the admin draft preview. What it shows is chosen in
  // src/lib/server/note-page.ts. The column on the right stays empty until PUBLIC-09C adds the chat.
  import NotePane from '$lib/components/NotePane.svelte';
  import { topicTint } from '$lib/utils/note-panes';
  import { categoryLabel } from '$lib/utils/note-taxonomy';

  type NoteLink = { sourceSlug: string; words: string; sentence: string; wordsStart: number };

  type Props = {
    note: {
      slug: string;
      title: string;
      takeaway: string | null;
      category: string | null;
      tags: string[] | null;
      image: string | null;
      mediaType: string;
      publishedAt: Date | null;
      series: string | null;
      minutes: number;
    };
    bodyHtml: string;
    /** The body starts with a heading that says the title again. */
    repeatsTitle: boolean;
    contents: { id: string; title: string; isSub: boolean }[];
    /** Notes linked by the author in either direction, each with the sentences that link them. */
    linked: {
      slug: string;
      title: string;
      takeaway: string | null;
      category: string | null;
      links: NoteLink[];
    }[];
    /** Notes the site found by comparing texts. */
    similar: { slug: string; title: string; category: string | null; publishedAt: Date | null }[];
  };

  let { note, bodyHtml, repeatsTitle, contents, linked, similar }: Props = $props();

  const LONG_TITLE = 70; // characters; a longer one is set smaller
  const MAX_HANGING = 3; // the rest are only in the list after the body
  const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' });

  let body: HTMLElement;
  let rail = $state<HTMLElement>();

  // --- Where the reader is ---

  const READING_LINE = 0.2; // how far down the window a heading counts as reached
  const SCROLL_MARGIN = 30; // where the browser puts a heading it scrolls to; the CSS below sets it

  let current = $state(-1);
  let read = $state(0);

  function followReading() {
    if (contents.length < 2) return;

    const tops = contents.map(
      ({ id }) => document.getElementById(id)?.getBoundingClientRect().top ?? Infinity,
    );
    const height = window.innerHeight;
    const room = document.documentElement.scrollHeight - height;
    const left = room - window.scrollY;

    // The line moves to the bottom of the window as the page runs out, so short sections at the end
    // get their turn too.
    const lastStretch = Math.min(room, height * (1 - READING_LINE));
    const ended = lastStretch > 0 ? Math.min(1, Math.max(0, 1 - left / lastStretch)) : 0;
    const line = height * (READING_LINE + (1 - READING_LINE) * ended);
    let at = Math.max(0, tops.filter((top) => top <= line).length - 1);

    // A section the reader has just gone to is the current one, even when it is so short that the
    // next has passed the line, or so near the end that the page can't scroll to it.
    const target = contents.findIndex(({ id }) => window.location.hash === `#${id}`);
    const landed =
      Math.abs(tops[target] - SCROLL_MARGIN) < 4 ||
      (left < 2 && tops[target] > SCROLL_MARGIN && tops[target] < height);
    if (landed) at = target;

    const moved = at !== current;
    current = at;

    const link = rail?.querySelectorAll('a')[at]?.getBoundingClientRect();
    const list = rail?.querySelector('ol')?.getBoundingClientRect();
    if (!rail || !link || !list?.height) return; // the rail isn't shown on a phone

    const end = tops[at + 1] ?? body.getBoundingClientRect().bottom;
    const part = Math.min(1, Math.max(0, (line - tops[at]) / Math.max(1, end - tops[at])));
    read = (link.top - list.top + link.height * part) / list.height;

    // Contents longer than the window scroll inside themselves: keep the current link in view
    const frame = rail.getBoundingClientRect();
    if (moved && (link.top < frame.top || link.bottom > frame.bottom)) {
      rail.scrollTop += link.top - frame.top - frame.height / 2;
    }
  }

  $effect(() => {
    void bodyHtml; // a link to another note keeps this component and changes the body
    followReading();
  });

  // --- Code block buttons, which are part of the body's HTML ---

  let copyStatus = $state('');

  $effect(() => {
    const onclick = (event: MouseEvent) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-role]');
      const block = button?.closest('.ga-code-block');
      if (!button || !block) return;

      if (button.dataset.role === 'wrap-toggle') {
        button.setAttribute('aria-pressed', String(block.classList.toggle('ga-code-block--wrap')));
      } else {
        void copyCode(button, block.querySelector('code'));
      }
    };
    body.addEventListener('click', onclick);
    return () => body.removeEventListener('click', onclick);
  });

  async function copyCode(button: HTMLButtonElement, code: HTMLElement | null) {
    if (!code) return;
    try {
      await navigator.clipboard.writeText((code.textContent ?? '').replace(/\n$/, ''));
      button.textContent = 'Copied';
      copyStatus = 'Code copied';
    } catch {
      // The browser refused, so leave the code selected for the reader to copy
      window.getSelection()?.selectAllChildren(code);
      button.textContent = 'Selected';
      copyStatus = 'Code selected';
    }
    setTimeout(() => {
      button.textContent = 'Copy';
      copyStatus = '';
    }, 1600);
  }
</script>

<svelte:window onscroll={followReading} onresize={followReading} onhashchange={followReading} />

{#snippet contentsList()}
  <ol>
    {#each contents as { id, title, isSub }, i (id)}
      <li class:sub={isSub}>
        <a href="#{id}" aria-current={i === current ? 'true' : undefined}>{title}</a>
      </li>
    {/each}
  </ol>
{/snippet}

{#snippet date(value: Date | null)}
  {#if value}
    <time datetime={value.toISOString()}>{dateFormat.format(value)}</time>
  {:else}
    <span>No date recorded</span>
  {/if}
{/snippet}

<main id="main" tabindex="-1" class="note-page">
  <article aria-labelledby="note-title">
    <header class="hero" class:alone={linked.length === 0}>
      <NotePane category={note.category} class="lead">
        <div class="lead-text">
          <h1 id="note-title" class:long={note.title.length > LONG_TITLE}>{note.title}</h1>
          {#if note.takeaway}<p class="take">{note.takeaway}</p>{/if}
          <p class="facts">
            {@render date(note.publishedAt)}
            <span>{note.minutes} minute read</span>
            {#if note.category}
              <a href="/notes?topic={note.category}">{categoryLabel(note.category)}</a>
            {/if}
            {#if note.series}<span>Part of {note.series}</span>{/if}
          </p>
        </div>
      </NotePane>
      {#if linked.length > 0}
        <ul class="hang" aria-label="Linked notes">
          {#each linked.slice(0, MAX_HANGING) as { slug, title, category, links } (slug)}
            <NotePane tag="li" {category} class="hung">
              <p class="words">{links[0].words}</p>
              <a href="/notes/{slug}">{title}</a>
            </NotePane>
          {/each}
        </ul>
      {/if}
    </header>

    {#if note.image}
      <div class="cover">
        {#if note.mediaType === 'video-mp4'}
          <video src={note.image} controls preload="metadata" aria-label="Cover video for {note.title}">
            <track kind="captions" />
          </video>
        {:else}
          <img src={note.image} alt="Cover for {note.title}" />
        {/if}
      </div>
    {/if}

    <div class="read" class:with-rail={contents.length > 1} style:--g={topicTint(note.category)}>
      {#if contents.length > 1}
        <nav class="rail" aria-label="Contents" bind:this={rail}>
          <div class="track" style:--read={read} aria-hidden="true"></div>
          {@render contentsList()}
        </nav>
        <details class="contents">
          <summary>Contents</summary>
          <nav aria-label="Contents">{@render contentsList()}</nav>
        </details>
      {/if}
      <div>
        <div id="opening" class="body" class:repeats-title={repeatsTitle} bind:this={body}>
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html bodyHtml}
        </div>
        {#if note.tags?.length}
          <p class="tags">
            Tagged {#each note.tags as tag, i (tag)}{i > 0 ? ', ' : ''}<a
                href="/notes?q={encodeURIComponent(tag)}">{tag}</a
              >{/each}
          </p>
        {/if}
      </div>
    </div>
    <p class="sr" role="status">{copyStatus}</p>
  </article>

  {#if linked.length > 0}
    <section class="after" aria-labelledby="linked-notes">
      <h2 id="linked-notes">Where this note meets {linked.length > 1 ? 'others' : 'another'}</h2>
      <ul class="pairs">
        {#each linked as { slug, title, takeaway, category, links } (slug)}
          {@const says = ({ sourceSlug }: NoteLink) =>
            sourceSlug === note.slug ? 'This note says' : `${title} says`}
          <li>
            <NotePane category={note.category} class="pair-this">
              <p class="says">{says(links[0])}</p>
            </NotePane>
            <NotePane {category} class="pair-other">
              <div class="sentences">
                {#each links as link, i (link.sourceSlug)}
                  {@const { words, sentence, wordsStart } = link}
                  {#if i > 0}<p class="says">{says(link)}</p>{/if}
                  <p>
                    {sentence.slice(0, wordsStart)}<strong>{words}</strong>{sentence.slice(
                      wordsStart + words.length,
                    )}
                  </p>
                {/each}
              </div>
              <div class="about">
                <h3><a href="/notes/{slug}">{title}</a></h3>
                {#if takeaway}<p>{takeaway}</p>{/if}
              </div>
            </NotePane>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if similar.length > 0}
    <section class="after" aria-labelledby="similar-notes">
      <h2 id="similar-notes">Similar notes</h2>
      <p class="how">Found by the site from what the notes say, not linked by the author.</p>
      <ul class="similar">
        {#each similar as { slug, title, category, publishedAt } (slug)}
          <li>
            <h3><a href="/notes/{slug}">{title}</a></h3>
            <p class="facts">
              {@render date(publishedAt)}
              {#if category}<span>{categoryLabel(category)}</span>{/if}
            </p>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</main>

<style>
  .note-page {
    max-width: 1520px;
    margin: 0 auto;
    padding: 0 var(--gut);
  }

  .note-page > * {
    min-width: 0;
  }

  ul,
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 20px;
    margin: 0;
    font-size: 16px;
  }

  .facts a,
  .tags a,
  .body :global(a) {
    color: inherit;
    text-decoration: underline;
  }

  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* --- The note's pane, with the notes it links with over its lower edge ---
     Three shared rows: the note's text, the overlaps, and what sticks out below. The panes span
     them, so an overlap is always exactly as tall as the words in it. */
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto auto;
  }

  .hero :global(.lead) {
    grid-area: 1 / 1 / 3 / 2;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: subgrid;
  }

  .lead-text {
    padding: 44px 64px 38px 48px;
  }

  h1 {
    margin: 0;
    font-size: clamp(40px, 5vw, 74px);
    line-height: 1.02;
    letter-spacing: -0.025em;
    overflow-wrap: break-word;
  }

  h1.long {
    font-size: clamp(30px, 3.6vw, 50px);
    line-height: 1.08;
  }

  .take {
    max-width: 34em;
    margin: 18px 0 0;
    font: 400 22px/1.42 var(--his);
    overflow-wrap: break-word;
    text-wrap: pretty;
  }

  .lead-text .facts {
    margin-top: 18px;
  }

  .hang {
    grid-area: 2 / 1 / 4 / 2;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-template-rows: subgrid;
    column-gap: 20px;
    margin: 0 48px;
  }

  .hang :global(.hung) {
    grid-row: 1 / 3;
    display: grid;
    grid-template-rows: subgrid;
    overflow-wrap: break-word;
  }

  .words {
    display: flex;
    align-items: center;
    min-height: 90px;
    margin: 0;
    padding: 10px 16px;
    font: italic 500 17px/1.22 var(--his);
  }

  .words,
  .hang a {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .hang a {
    padding: 14px 16px 20px;
    color: inherit;
    font: 700 20px/1.16 var(--his);
    text-decoration: none;
  }

  .hang a:hover {
    text-decoration: underline;
  }

  .cover {
    margin-top: 40px;
    aspect-ratio: 16 / 9;
  }

  .cover img,
  .cover video {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  /* --- Contents and body --- */
  .read {
    display: grid;
    grid-template-columns: minmax(0, 640px);
    justify-content: center;
    gap: 0 clamp(28px, 3.4vw, 60px);
    padding: 54px 44px 0 0;
  }

  .read.with-rail {
    grid-template-columns: 196px minmax(0, 640px);
  }

  .contents {
    display: none;
  }

  .rail {
    position: sticky;
    top: 24px;
    align-self: start;
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr);
    gap: 0 16px;
    max-height: calc(100dvh - 48px);
    padding: 4px 6px 4px 0;
    overflow-y: auto;
    scrollbar-width: thin;
  }

  .track {
    background: linear-gradient(var(--g) 0 0) top / 100% calc(var(--read) * 100%) no-repeat var(--well);
  }

  .rail a,
  .contents a {
    display: block;
    color: var(--soft);
    font: 400 16px/1.3 var(--his);
    overflow-wrap: break-word;
    text-decoration: none;
  }

  .rail a {
    padding: 6px 0;
  }

  .sub a {
    padding-left: 14px;
  }

  .rail a:hover,
  .contents a:hover {
    color: var(--ink);
    text-decoration: underline;
  }

  .rail a[aria-current],
  .contents a[aria-current] {
    color: var(--ink);
    font-weight: 700;
  }

  .rail a:focus-visible {
    outline-offset: -3px;
  }

  .tags {
    margin: 34px 0 0;
    color: var(--soft);
    font-size: 16px;
    line-height: 1.7;
    overflow-wrap: anywhere;
  }

  .tags a {
    color: var(--ink);
  }

  /* --- The body. Its HTML comes from src/lib/server/markdown.ts, so everything inside is :global.
     Code blocks are styled in app.css. --- */
  .body {
    font: 400 19px/1.66 var(--his);
    overflow-wrap: break-word;
    scroll-margin-top: 30px;
  }

  .body :global(:is(p, ul, ol)) {
    margin: 0 0 1.15em;
    padding: 0;
  }

  .body :global(:is(h1, h2, h3, h4, h5, h6)) {
    margin: 58px 0 20px;
    font-family: var(--his);
    font-weight: 700;
    line-height: 1.12;
    letter-spacing: -0.015em;
    scroll-margin-top: 30px;
    text-wrap: balance;
  }

  .body :global(h1) {
    font-size: 37px;
  }

  .body :global(h2) {
    font-size: 33px;
  }

  .body :global(h3) {
    margin: 44px 0 14px;
    font-size: 26px;
  }

  .body :global(:is(h4, h5, h6)) {
    margin: 34px 0 10px;
    font-size: 21px;
  }

  .body :global(> :first-child),
  .repeats-title :global(> :nth-child(2)) {
    margin-top: 0;
  }

  .body :global(> :last-child) {
    margin-bottom: 0;
  }

  /* Kept in the page, because links can point to it */
  .repeats-title :global(> :first-child) {
    position: absolute;
    clip-path: inset(50%);
  }

  .body :global(.note-link) {
    margin: 0 -0.08em;
    padding: 0.04em 0.2em;
    background: var(--g);
    font-weight: 600;
    text-decoration: none;
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
  }

  .body :global(.note-link:hover) {
    text-decoration: underline;
  }

  /* Lists: tinted rectangles, and sans numerals that keep the author's starting number */
  .body :global(li) {
    position: relative;
    margin-bottom: 0.42em;
    padding-left: 28px;
    list-style: none;
  }

  .body :global(li > :is(p, ul, ol)) {
    margin-bottom: 0.42em;
  }

  .body :global(li > :is(ul, ol)) {
    margin-top: 0.42em;
  }

  .body :global(ul > li::before) {
    content: '';
    position: absolute;
    top: 0.62em;
    left: 2px;
    width: 12px;
    height: 9px;
    background: var(--g);
  }

  .body :global(ol > li) {
    padding-left: 34px;
  }

  .body :global(ol > li::before) {
    content: counter(list-item);
    position: absolute;
    left: 0;
    font: 600 16px/1.95 var(--site);
  }

  .body :global(li.task-list-item::before) {
    content: none;
  }

  .body :global(li.task-list-item input) {
    position: absolute;
    top: 0.5em;
    left: 0;
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--ink);
  }

  .body :global(blockquote) {
    margin: 26px 0 34px;
    padding: 22px 28px 24px;
    background: var(--g);
    font-size: 25px;
    font-weight: 500;
    line-height: 1.34;
  }

  /* Only the outer quote is a pane: a second tint on top would read as a link */
  .body :global(blockquote blockquote) {
    margin: 0.8em 0;
    padding: 0 0 0 20px;
    border-left: 3px solid currentColor;
    background: none;
    font-size: 0.85em;
  }

  .body :global(blockquote > :last-child) {
    margin-bottom: 0;
  }

  .body :global(:not(pre) > code) {
    padding: 0.12em 0.34em;
    background: var(--well);
    font-size: 0.83em;
    overflow-wrap: anywhere;
  }

  .body :global(hr) {
    margin: 44px 0;
    border: 0;
    border-top: 1px solid var(--line);
  }

  .body :global(.table-scroll) {
    margin: 8px 0 32px;
    overflow-x: auto;
  }

  .body :global(table) {
    width: 100%;
    border-collapse: collapse;
    font-size: 17px;
    line-height: 1.4;
  }

  /* With many columns a phone would leave one word a line, so scroll sooner */
  .body :global(table:has(th:nth-child(4))) {
    min-width: 520px;
  }

  .body :global(th) {
    border-bottom: 3px solid var(--ink);
  }

  .body :global(td) {
    border-bottom: 1px solid var(--line);
  }

  .body :global(:is(th, td)) {
    padding: 12px 20px 12px 0;
    vertical-align: top;
  }

  .body :global(:is(th, td):last-child) {
    padding-right: 0;
  }

  .body :global(:is(th, td):not([align])) {
    text-align: left;
  }

  /* `anywhere` would let a column shrink to one letter instead of scrolling */
  .body :global(td code) {
    overflow-wrap: normal;
  }

  .body :global(img),
  .body :global(video) {
    display: block;
    max-width: 100%;
    height: auto;
  }

  .body :global(.inline-media) {
    margin: 8px 0 36px;
  }

  .body :global(.inline-media--left) {
    width: 70%;
  }

  .body :global(.inline-media__asset) {
    width: 100%;
  }

  .body :global(.inline-media__asset--video) {
    aspect-ratio: 16 / 9;
    background: var(--well);
  }

  .body :global(.inline-media__caption) {
    margin-top: 10px;
    color: var(--soft);
    font: 400 16px/1.45 var(--site);
  }

  .body :global(.mermaid-diagram) {
    margin: 8px 0 32px;
    padding: 20px;
    background: var(--well);
    overflow-x: auto;
  }

  .body :global(:is(.table-scroll, .mermaid-diagram):focus-visible) {
    outline-offset: -3px;
  }

  .body :global(.footnotes) {
    margin-top: 44px;
    padding-top: 20px;
    border-top: 1px solid var(--line);
    font-size: 17px;
  }

  .body :global(.footnotes .sr-only) {
    position: absolute;
    clip-path: inset(50%);
  }

  .body :global(sup) {
    font: 400 0.7em/0 var(--site);
  }

  /* --- Linked and similar notes --- */
  .after {
    padding: 84px 44px 0 0;
  }

  .after > h2 {
    margin: 0 0 24px;
    font-size: 40px;
  }

  .after h3 {
    margin: 0;
    font-size: 24px;
    overflow-wrap: break-word;
  }

  .after h3 a {
    color: inherit;
    text-decoration: none;
  }

  .after h3 a:hover {
    text-decoration: underline;
  }

  /* Each pair is three rows, shared along the line so the overlaps match in height. This note's pane
     covers the first two and the other note's the last two. */
  .pairs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr));
    column-gap: 26px;
    margin-bottom: -26px;
  }

  .pairs > li {
    grid-row: span 3;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: subgrid;
    margin-bottom: 26px;
  }

  .pairs :global(.pair-this),
  .pairs :global(.pair-other) {
    grid-column: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: subgrid;
    overflow-wrap: anywhere;
  }

  .pairs :global(.pair-this) {
    grid-row: 1 / 3;
  }

  .pairs :global(.pair-other) {
    grid-row: 2 / 4;
  }

  .says {
    margin: 0;
    padding: 16px 20px;
    font-size: 16px;
  }

  .sentences {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 10px;
    min-height: 160px;
    padding: 14px 20px;
  }

  .sentences p {
    margin: 0;
    font: italic 400 17.5px/1.36 var(--his);
  }

  .sentences strong {
    font-style: normal;
    font-weight: 700;
  }

  .sentences .says {
    padding: 0;
    font: 400 16px/1.4 var(--site);
  }

  .about {
    padding: 18px 20px 22px;
  }

  .about p {
    margin: 8px 0 0;
    font: 400 17px/1.45 var(--his);
  }

  .how {
    max-width: 36em;
    margin: -12px 0 14px;
    color: var(--soft);
  }

  .similar li {
    padding: 18px 0 20px;
    border-top: 1px solid var(--line);
  }

  .similar .facts {
    margin-top: 6px;
    color: var(--soft);
  }

  /* The chat's column. Nothing is drawn in it until PUBLIC-09C. */
  @media (min-width: 1240px) {
    .note-page {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 392px;
    }

    .note-page > * {
      grid-column: 1;
    }
  }

  @media (max-width: 1239px) {
    .read,
    .after {
      padding-right: 0;
    }

    .read {
      padding-top: 40px;
    }
  }

  /* On a phone the linked notes sit inside the note's pane and stick out on the right */
  @media (max-width: 899px) {
    .hero {
      grid-template-rows: auto auto 22px;
    }

    .hero :global(.lead) {
      grid-row: 1 / 4;
      margin-right: 28px;
    }

    .hero.alone :global(.lead) {
      margin-right: 0;
    }

    .lead-text {
      padding: 26px 20px 30px;
    }

    .hero.alone .lead-text {
      padding-bottom: 8px;
    }

    .take {
      margin-top: 14px;
      font-size: 19px;
    }

    .hang {
      grid-row: 2;
      grid-template: none;
      row-gap: 8px;
      margin: 0 0 0 40px;
    }

    .hang :global(.hung) {
      grid-row: auto;
      display: flex;
      flex-direction: column;
    }

    .hang a {
      padding: 11px 44px 0 14px;
      font-size: 18px;
    }

    .words {
      order: 1;
      min-height: 0;
      padding: 2px 44px 12px 14px;
      font-size: 16px;
    }

    .cover {
      margin-top: 28px;
    }

    .read,
    .read.with-rail {
      display: block;
      max-width: 640px;
      margin: 0 auto;
    }

    .rail {
      display: none;
    }

    .contents {
      display: block;
      margin-bottom: 32px;
      border-block: 1px solid var(--line);
    }

    .contents summary {
      min-height: 44px;
      padding: 10px 0;
      font-weight: 600;
      cursor: pointer;
    }

    .contents ol {
      padding-bottom: 12px;
    }

    .contents a {
      padding: 11px 0;
      font-size: 18px;
    }

    .contents .sub a {
      padding-left: 14px;
    }

    .body {
      font-size: 18px;
    }

    .body :global(:is(h1, h2)) {
      margin-top: 46px;
      font-size: 28px;
    }

    .body :global(h3) {
      margin-top: 36px;
      font-size: 24px;
    }

    .body :global(blockquote) {
      padding: 18px 20px;
      font-size: 21px;
    }

    .body :global(.inline-media--left) {
      width: 100%;
    }

    .after {
      padding-top: 60px;
    }

    .after > h2 {
      font-size: 32px;
    }
  }
</style>
