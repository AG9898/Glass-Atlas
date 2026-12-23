<script lang="ts">
  // Questions to ask with one press.
  type Props = {
    questions: readonly string[];
    onask: (question: string) => void;
    /** The question that is being shown, which is marked. */
    current?: string;
    /** One line that scrolls sideways on a phone. */
    inOneLine?: boolean;
  };

  let { questions, onask, current, inOneLine = false }: Props = $props();
</script>

<ul class={{ line: inOneLine }}>
  {#each questions as question (question)}
    <li>
      <button type="button" aria-current={question === current ? 'true' : undefined} onclick={() => onask(question)}>
        {question}
      </button>
    </li>
  {/each}
</ul>

<style>
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  button {
    min-height: 36px;
    padding: 5px 12px;
    border: 1px solid var(--on-line);
    background: none;
    color: var(--on);
    font: 400 16px/1.3 var(--site);
    text-align: left;
    cursor: pointer;
  }

  button:hover {
    border-color: var(--on);
  }

  button:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 2px;
  }

  [aria-current] {
    border-color: var(--on);
    background: var(--on);
    color: var(--chat);
    font-weight: 600;
  }

  @media (max-width: 899px) {
    button {
      min-height: 44px;
    }

    .line {
      flex-wrap: nowrap;
      /* Room for the focus ring, which scrolling would cut off */
      margin: -6px calc(-1 * var(--pad)) -6px -6px;
      padding: 6px var(--pad) 6px 6px;
      overflow-x: auto;
      scrollbar-width: none;
    }

    .line li {
      flex: none;
    }
  }
</style>
