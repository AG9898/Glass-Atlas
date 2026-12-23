<script lang="ts">
  // A note's title in an answer component. It opens the note.
  import type { AnswerNote } from '$lib/utils/chat-components';

  let { note, underlined = false }: { note: AnswerNote; underlined?: boolean } = $props();
</script>

<h4 class={{ underlined }}><a href="/notes/{note.slug}">{note.title}</a></h4>

<style>
  h4 {
    margin: 0;
    font: 700 19px/1.18 var(--his);
    overflow-wrap: anywhere;
  }

  a {
    color: inherit;
    text-decoration: none;
    text-underline-offset: 0.2em;
  }

  .underlined a,
  a:hover {
    text-decoration: underline;
  }

  .underlined a:hover {
    text-decoration-thickness: 2px;
  }

  a:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 2px;
  }
</style>
