<script module lang="ts">
  import type { AnswerNode } from '$lib/utils/chat-markdown';

  const childrenOf = (node: AnswerNode | undefined): AnswerNode[] =>
    node && 'children' in node ? node.children : [];
</script>

<script lang="ts">
  // An answer's text. The model writes it, so it is only ever shown as text in elements chosen here:
  // never as HTML, and with links to this site's own pages alone. See chat-markdown.ts.
  import { answerParser, loadAnswerParser } from './answer-parser.svelte';

  type Props = { text: string; isWriting?: boolean; small?: boolean };

  let { text, isWriting = false, small = false }: Props = $props();

  $effect(() => void loadAnswerParser());

  const nodes = $derived.by((): AnswerNode[] => {
    try {
      const parsed = answerParser()?.parseAnswer(text, isWriting);
      if (parsed) return parsed;
    } catch {
      // Fall through to plain text.
    }
    return text
      .replace(/\[\[(?:[^[\]|]*\|)?([^[\]]*)\]\]/g, '$1')
      .split(/\n{2,}/)
      .map((value) => ({ type: 'paragraph', children: [{ type: 'text', value }] }));
  });
</script>

{#snippet show(nodes: AnswerNode[])}
  <!-- One line, because a space between the parts would show -->
  {#each nodes as node}{#if node.type === 'text'}{node.value}{:else if node.type === 'inlineCode'}<code>{node.value}</code>{:else if node.type === 'break'}<br />{:else if node.type === 'link'}<a href={node.href}>{@render show(node.children)}</a>{:else if node.type === 'strong'}<strong>{@render show(node.children)}</strong>{:else if node.type === 'emphasis'}<em>{@render show(node.children)}</em>{:else if node.type === 'delete'}<del>{@render show(node.children)}</del>{:else if node.type === 'paragraph'}<p>{@render show(node.children)}</p>{:else if node.type === 'heading'}<h4>{@render show(node.children)}</h4>{:else if node.type === 'blockquote'}<blockquote>{@render show(node.children)}</blockquote>{:else if node.type === 'code'}<!-- svelte-ignore a11y_no_noninteractive_tabindex --><pre tabindex="0"><code>{node.value}</code></pre>{:else if node.type === 'thematicBreak'}<hr />{:else if node.type === 'list'}{@render list(node)}{:else if node.type === 'listItem'}<li>{@render show(node.children)}</li>{:else if node.type === 'table'}{@render table(node.children)}{:else}{@render show(childrenOf(node))}{/if}{/each}
{/snippet}

{#snippet list({ start, children }: Extract<AnswerNode, { type: 'list' }>)}
  {#if start === null}
    <ul>{@render show(children)}</ul>
  {:else}
    <ol {start}>{@render show(children)}</ol>
  {/if}
{/snippet}

{#snippet table([head, ...rows]: AnswerNode[])}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="table" tabindex="0" role="group" aria-label="Table">
    <table>
      <thead>
        <tr>
          {#each childrenOf(head) as cell}<th scope="col">{@render show(childrenOf(cell))}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each rows as row}
          <tr>
            {#each childrenOf(row) as cell}<td>{@render show(childrenOf(cell))}</td>{/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/snippet}

<div class={['text', { small }]}>{@render show(nodes)}</div>

<style>
  .text {
    max-width: 36em;
    font-size: 19px;
    line-height: 1.52;
    overflow-wrap: break-word;
    text-wrap: pretty;
  }

  .small {
    font-size: 17px !important;
  }

  .text > :global(*) {
    margin: 12px 0 0;
  }

  .text > :global(:first-child) {
    margin-top: 0;
  }

  .text :global(:is(ul, ol)) {
    padding-left: 1.5em;
  }

  .text :global(ul) {
    list-style: disc;
  }

  .text :global(ol) {
    list-style: decimal;
  }

  .text :global(li) {
    margin-top: 6px;
  }

  /* Browsers space the digits as in a table, which looks odd in this font */
  .text :global(li)::marker {
    font-variant-numeric: normal;
  }

  .text :global(li > :is(p, ul, ol)) {
    margin: 6px 0 0;
  }

  .text :global(li > p:first-child) {
    margin-top: 0;
  }

  .text :global(h4) {
    margin-top: 20px;
    font: 600 20px/1.3 var(--site);
  }

  .text :global(a) {
    color: inherit;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  .text :global(a:hover) {
    text-decoration-thickness: 2px;
  }

  .text :global(blockquote) {
    padding-left: 16px;
    border-left: 3px solid var(--on);
  }

  .text :global(code) {
    padding: 0.1em 0.3em;
    background: color-mix(in srgb, var(--on) 14%, transparent);
    font-family: var(--code);
    font-size: 0.88em;
  }

  .text :global(pre) {
    padding: 14px 16px;
    overflow-x: auto;
    background: color-mix(in srgb, var(--on) 10%, transparent);
    font-size: 16px;
  }

  .text :global(pre code) {
    padding: 0;
    background: none;
  }

  .table {
    overflow-x: auto;
  }

  .table table {
    border-collapse: collapse;
    font-size: 16px;
  }

  .table :is(th, td) {
    padding: 8px 14px 8px 0;
    border-bottom: 1px solid var(--on-line);
    text-align: left;
    vertical-align: top;
  }

  .text :global(hr) {
    border: 0;
    border-top: 1px solid var(--on-line);
  }

  .text :global(:is(a, pre):focus-visible),
  .table:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: 2px;
  }

  @media (max-width: 899px) {
    .text {
      font-size: 18px;
    }
  }
</style>
