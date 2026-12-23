<script lang="ts">
  // In place of an answer, when the day's messages are used up.
  import { conversation } from './conversation.svelte';
</script>

<div class="limit">
  <h3 tabindex="-1">That’s all for now</h3>
  <p>{conversation.limit} Your question is still in the box.</p>
  <p><a href="/notes">See all notes</a></p>
</div>

<style>
  .limit {
    padding-top: 34px;
  }

  h3 {
    margin: 0;
    font: 600 30px/1.18 var(--site);
    letter-spacing: -0.018em;
  }

  /* Reading goes on from here when the question it replaces had the focus */
  h3:focus {
    outline: none;
  }

  p {
    max-width: 36em;
    margin: 12px 0 0;
    font-size: 19px;
    line-height: 1.52;
  }

  a {
    color: inherit;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  a:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 2px;
  }

  @media (max-width: 899px) {
    .limit {
      padding-top: 28px;
    }

    h3 {
      font-size: 25px;
    }

    p {
      font-size: 18px;
    }
  }
</style>
