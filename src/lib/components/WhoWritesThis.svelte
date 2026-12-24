<script lang="ts">
  // The end of the home page: who the author is, on two panes that overlap like the ones in the logo.
  import { onMount } from 'svelte';
  import { ABOUT_AUTHOR_ID, AUTHOR } from '$lib/utils/site';

  // The portfolio shows this site in a frame. None of these sites can be framed, so from there they need
  // a window of their own.
  let target = $state<'_blank'>();
  onMount(() => {
    if (window.top !== window) target = '_blank';
  });
</script>

<section id={ABOUT_AUTHOR_ID} aria-labelledby="who-title">
  <h2 id="who-title">Who writes this</h2>
  <div class="panes">
    <div class="me">
      <p>
        I’m a software engineer in Calgary. I came to software from geomatics engineering, and what interests
        me most now is agents and how engineering is changing around them.
      </p>
      <p>I learn about them by building things, and I write down here what I find.</p>
    </div>
    <ul class="reach">
      <li><a href={AUTHOR.portfolio} {target}>Projects and CV, on my portfolio</a></li>
      <li><a href="mailto:{AUTHOR.email}">{AUTHOR.email}</a></li>
      <li><a href={AUTHOR.github} rel="me" {target}>GitHub</a></li>
      <li><a href={AUTHOR.linkedin} rel="me" {target}>LinkedIn</a></li>
    </ul>
  </div>
</section>

<style>
  section {
    margin-top: 92px;
    scroll-margin-top: 30px;
  }

  h2 {
    margin: 0 0 22px;
    font-size: 40px;
  }

  /* The overlap is the middle column and the middle row */
  .panes {
    --over: 72px;
    display: grid;
    grid-template-columns: minmax(0, 1.55fr) var(--over) minmax(0, 1fr);
    grid-template-rows: 36px auto 36px;
    max-width: 1080px;
  }

  .me,
  .reach {
    margin: 0;
    box-shadow: inset -2px -2px 0 rgb(0 0 0 / 0.16); /* as in NotePane.svelte */
  }

  .me {
    grid-area: 1 / 1 / 3 / 3;
    padding: 28px calc(var(--over) + 32px) 30px 32px;
    background: var(--topic-amber);
    font: 400 21px/1.5 var(--his);
  }

  p {
    margin: 0;
  }

  p + p {
    margin-top: 12px;
  }

  .reach {
    grid-area: 2 / 2 / 4 / 4;
    padding: 20px 32px 20px calc(var(--over) + 32px);
    background: var(--topic-blue);
    font-size: 18px;
    list-style: none;
  }

  a {
    display: inline-block;
    padding: 9px 0;
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 0.2em;
    overflow-wrap: anywhere;
  }

  a:hover {
    text-decoration-thickness: 2px;
  }

  @media (max-width: 899px) {
    section {
      margin-top: 60px;
    }

    h2 {
      font-size: 32px;
    }

    /* One above the other: the overlap is the middle row */
    .panes {
      --over: 36px;
      grid-template-columns: 28px minmax(0, 1fr);
      grid-template-rows: auto var(--over) auto;
    }

    .me {
      grid-area: 1 / 1 / 3 / 3;
      padding: 20px 20px calc(var(--over) + 20px);
      font-size: 18px;
    }

    .reach {
      grid-area: 2 / 2 / 4 / 3;
      padding: calc(var(--over) + 12px) 20px 12px;
    }
  }
</style>
