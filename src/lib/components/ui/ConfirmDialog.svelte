<script lang="ts">
  // A button that asks before it does something that can't be undone. "Yes" posts to a form action.
  import { AlertDialog } from 'bits-ui';
  import type { Snippet } from 'svelte';

  type Props = {
    /** On the button that opens it. */
    label: string;
    title: string;
    confirmLabel: string;
    cancelLabel: string;
    action: string;
    /** Sent with the form. */
    fields: Record<string, string>;
    /** What happens, in a sentence or two. */
    children: Snippet;
  };

  let { label, title, confirmLabel, cancelLabel, action, fields, children }: Props = $props();
</script>

<AlertDialog.Root>
  <AlertDialog.Trigger class="ga-btn ga-btn-danger ga-btn-md">{label}</AlertDialog.Trigger>
  <AlertDialog.Portal>
    <AlertDialog.Overlay class="ga-confirm-overlay" />
    <AlertDialog.Content class="ga-confirm">
      <AlertDialog.Title class="ga-confirm-title" level={2}>{title}</AlertDialog.Title>
      <AlertDialog.Description>{@render children()}</AlertDialog.Description>
      <form method="POST" {action}>
        {#each Object.entries(fields) as [name, value] (name)}
          <input type="hidden" {name} {value} />
        {/each}
        <!-- First, so that Tab reaches it before the other one -->
        <AlertDialog.Cancel class="ga-btn ga-btn-ghost ga-btn-md" type="button">{cancelLabel}</AlertDialog.Cancel>
        <AlertDialog.Action class="ga-btn ga-btn-danger ga-btn-md" type="submit">{confirmLabel}</AlertDialog.Action>
      </form>
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>

<style>
  /* Bits puts these at the end of <body>, out of reach of scoped styles */
  :global(.ga-confirm-overlay) {
    position: fixed;
    inset: 0;
    z-index: 90;
    background: rgb(0 0 0 / 0.6);
  }

  :global(.ga-confirm) {
    position: fixed;
    top: 50%;
    left: 50%;
    z-index: 91;
    display: grid;
    gap: 16px;
    width: min(30rem, 100vw - 32px);
    max-height: calc(100dvh - 32px);
    overflow: auto;
    padding: 28px;
    border: 1px solid var(--ink);
    background: var(--page);
    color: var(--ink);
    translate: -50% -50%;
  }

  :global(.ga-confirm-title) {
    font: 700 26px/1.2 var(--his);
    overflow-wrap: anywhere;
  }

  form {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 4px;
  }
</style>
