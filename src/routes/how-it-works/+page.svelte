<script lang="ts">
  import PageHead from '$lib/components/PageHead.svelte';
</script>

<PageHead
  title="How this site works"
  description="How Glass Atlas works: how the notes link, how the chat answers questions, and what the site is built with."
/>

<main id="main" tabindex="-1" class="ga-text-page">
  <h1>How this site works</h1>
  <p>
    Glass Atlas is where I publish my notes on building software. You can read them, or ask the chat about
    them, or about my work.
  </p>

  <h2>The notes</h2>
  <p>
    Each note is about one thing, such as an idea, a decision or a way of working. Where it leads to another note, I
    put the link inside a sentence, so the sentence says how the two are related.
  </p>
  <p>
    On the site, a note is a pane of coloured glass, and the colour goes with its topic. Panes overlap only when one
    note links to the other. Every note page shows the notes it links with and the sentence behind each link, and
    the <a href="/notes#map">notes map</a> lets you move from note to note that way. Some pages also list similar
    notes. The site picks those by comparing the text, so they aren’t links I made.
  </p>
  <p>
    I write in Markdown. I can also have an AI agent interview me and turn my answers into a draft, but it can’t
    publish anything. I do that myself.
  </p>

  <h2>The chat</h2>
  <p>
    The chat talks like me, but it’s an AI model. It gets my published notes to answer from, and the text of my
    portfolio when you ask about my work. When you ask something, the site looks for the parts of my notes that come
    closest to your question and sends them to the model along with it. The model is told to answer from those parts
    and nothing else it knows.
  </p>
  <p>
    An answer based on my notes shows which ones it used, each with a link to the note and to the section that came
    closest. If no note covers your question, the chat says so and points you to the closest ones, if there are any. You
    can also ask a follow-up, because the last few messages go to the model too.
  </p>
  <p>It can still get things wrong. If an answer and a note disagree, go with the note.</p>

  <h2>Questions about my work</h2>
  <p>
    My notes rarely say where I work, what I studied or what a project is built with.
    <a href="https://adenguo.com">My portfolio</a> does, so the model gets the matching parts of its text for those
    questions. The answer says that it comes from there and links to the page it’s about.
  </p>
  <p>
    If you follow that link, your conversation is copied to my portfolio, so you can go on where you were. It works
    the other way too: when you come here from the chat on my portfolio, that conversation comes along. Every message is deleted from both places at the same time, a day after it was sent. If you delete the conversation here
    before that, the copy stays until then.
  </p>

  <h2>From a saved note to an answer</h2>
  <ol>
    <li>
      When I save a note, the site splits it into parts and turns each part into a list of numbers that stands for its
      meaning. Those are called embeddings, and they’re stored in the database with the note.
    </li>
    <li>
      When you ask a question, it’s turned into numbers the same way. The database finds the parts with the closest
      meaning, and a second search looks for your words in titles, topics and tags.
    </li>
    <li>The best matches go to the model with your question, and you see the answer while it’s being written.</li>
  </ol>
  <p>
    A few questions skip the search. If you ask which note is newest or how many there are, the model gets a list of
    published notes instead. The suggested question, “How does this site work?”, gets a reply written in advance.
  </p>

  <h2>What it’s built with</h2>
  <dl>
    <div>
      <dt>Site</dt>
      <dd>SvelteKit and Svelte 5, in TypeScript</dd>
    </div>
    <div>
      <dt>Styling</dt>
      <dd>Tailwind CSS, and Bits UI for dialogs and menus</dd>
    </div>
    <div>
      <dt>Database</dt>
      <dd>Postgres on Neon, with pgvector for the embeddings and Drizzle for the queries</dd>
    </div>
    <div>
      <dt>Chat</dt>
      <dd>Free models through OpenRouter, with a second one to fall back on. OpenRouter makes the embeddings too</dd>
    </div>
    <div>
      <dt>Editor</dt>
      <dd>Part of this site, behind a GitHub sign-in through Auth.js</dd>
    </div>
    <div>
      <dt>Hosting</dt>
      <dd>Railway, which puts every change to the main branch live</dd>
    </div>
  </dl>

  <p class="next">Now try it: <a href="/notes">read the notes</a> or <a href="/ask">ask the chat</a>.</p>
</main>

<style>
  /* The author's own words, set like a note's body */
  main {
    font-family: var(--his);
    line-height: 1.66;
  }

  h2 {
    margin: 58px 0 20px;
    font-size: 33px;
    line-height: 1.12;
  }

  ol {
    margin: 0 0 1.15em;
    padding: 0;
    list-style: none;
  }

  li {
    position: relative;
    margin-bottom: 0.42em;
    padding-left: 34px;
  }

  li::before {
    content: counter(list-item);
    position: absolute;
    left: 0;
    font: 600 16px/1.95 var(--site);
  }

  dl {
    margin: 0;
    line-height: 1.45;
  }

  dl div {
    display: grid;
    grid-template-columns: 112px minmax(0, 1fr);
    gap: 0 24px;
    padding: 14px 0 16px;
    border-top: 1px solid var(--line);
  }

  dt {
    font: 600 17px/1.62 var(--site);
  }

  dd {
    margin: 0;
  }

  main .next {
    margin: 58px 0 0;
  }

  @media (max-width: 899px) {
    h2 {
      margin-top: 46px;
      font-size: 28px;
    }

    main .next {
      margin-top: 46px;
    }
  }

  @media (max-width: 479px) {
    dl div {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
