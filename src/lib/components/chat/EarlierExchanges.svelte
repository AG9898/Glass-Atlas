<script lang="ts">
  // The answers before the one that is shown, folded up. Newest first.
  import { cutAnswer } from '$lib/utils/answer-words';
  import { readAnswer } from './answer-parser.svelte';
  import AnswerText from './AnswerText.svelte';
  import type { Exchange } from './conversation.svelte';

  type Props = {
    exchanges: Exchange[];
    /** Shows this one again in place of the current one. */
    onpick: (exchange: Exchange) => void;
  };

  let { exchanges, onpick }: Props = $props();
</script>

<div class="earlier">
  {#each exchanges as exchange (exchange.id)}
    {@const used = exchange.extras?.used ?? []}
    <details>
      <summary><span>{exchange.question}</span></summary>
      <AnswerText nodes={cutAnswer(readAnswer(exchange), exchange.shown)} small />
      <p>
        {#if used.length > 0}
          From
          {#each used as { slug, title }, i (slug)}{i === 0 ? '' : i === used.length - 1 ? ' and ' : ', '}<a
              href="/notes/{slug}">{title}</a
            >{/each}.
        {:else if exchange.extras?.portfolio?.isSource}
          From my portfolio.
        {/if}
        <button type="button" onclick={() => onpick(exchange)}>Bring this answer back</button>
      </p>
    </details>
  {/each}
</div>

<style>
  .earlier {
    margin-top: 30px;
    border-top: 1px solid var(--on-line);
  }

  details + details {
    border-top: 1px solid var(--on-line);
  }

  summary {
    display: flex;
    gap: 14px;
    align-items: baseline;
    padding: 14px 0;
    font-weight: 600;
    font-size: 17px;
    line-height: 1.35;
    list-style: none;
    cursor: pointer;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  summary span {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  summary::after {
    content: 'Show';
    color: var(--on-soft);
    font-weight: 400;
    font-size: 15px;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  [open] summary::after {
    content: 'Hide';
  }

  summary:focus-visible,
  a:focus-visible,
  button:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 2px;
  }

  p {
    margin: 6px 0 0;
    padding-bottom: 16px;
    color: var(--on-soft);
    font-size: 15px;
    line-height: 1.5;
  }

  a {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  button {
    padding: 6px 0;
    border: 0;
    background: none;
    color: var(--on);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 0.2em;
    cursor: pointer;
  }
</style>
