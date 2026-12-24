<script lang="ts">
  import { ConfirmDialog } from '$lib/components/ui';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const dateFormatter = new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC', // as on the site
  });

  function formatPublishedDate(note: PageData['notes'][number]): string {
    if (note.status !== 'published') return 'Not published';
    return dateFormatter.format(note.publishedAt ?? note.createdAt);
  }
</script>

<svelte:head>
  <title>Admin | Glass Atlas</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main id="main" tabindex="-1" class="admin-shell" aria-labelledby="admin-title">
  <section class="admin-header">
    <div>
      <h1 id="admin-title">Notes</h1>
      <p class="lede">All notes, newest first, drafts included.</p>
    </div>

    <a class="ga-btn ga-btn-primary ga-btn-md new-note" href="/admin/notes/new">New note</a>
  </section>

  {#if form?.message}
    <p class="form-message" role="alert">{form.message}</p>
  {/if}

  {#if data.notes.length === 0}
    <section class="empty-state" aria-label="No notes">
      <h2>No notes yet.</h2>
      <p>Start with a draft and publish it when it is ready.</p>
      <a class="ga-btn ga-btn-accent ga-btn-md" href="/admin/notes/new">Write the first note</a>
    </section>
  {:else}
    <section class="notes-table" aria-label="Admin notes list">
      <div class="table-head">
        <span>No.</span>
        <span>Title</span>
        <span>Status</span>
        <span>For the chat</span>
        <span>Published</span>
        <span>Actions</span>
      </div>

      {#each data.notes as note, index (note.slug)}
        <article class="note-row">
          <p class="note-number">{String(index + 1).padStart(2, '0')}</p>

          <div class="note-title-block">
            <h2>{note.title}</h2>
            <p>{note.slug}</p>
          </div>

          <p class:published={note.status === 'published'} class="status-badge">
            {note.status === 'published' ? 'Published' : 'Draft'}
          </p>

          <div class:warning={note.semanticIndexDisplay.showWarning} class="index-state">
            <strong>{note.semanticIndexDisplay.label}</strong>
            {#if note.semanticIndexDisplay.showWarning}
              <span>{note.semanticIndexDisplay.summary}</span>
            {/if}
          </div>

          <p class="published-date">{formatPublishedDate(note)}</p>

          <div class="row-actions">
            <a class="ga-btn ga-btn-ghost ga-btn-md" href={`/admin/notes/${note.slug}/edit`}>Edit</a>
            <ConfirmDialog
              label="Delete"
              title="Delete “{note.title}”?"
              confirmLabel="Delete note"
              cancelLabel="Keep it"
              action="?/delete"
              fields={{ slug: note.slug }}
            >
              {note.status === 'published'
                ? 'It disappears from the site, and links to it stop working.'
                : 'It is a draft, so nothing changes on the site.'} This can’t be undone.
            </ConfirmDialog>
          </div>
        </article>
      {/each}
    </section>
  {/if}
</main>

<style>
  .admin-shell {
    max-width: 1520px;
    margin: 0 auto;
    padding: 36px var(--gut) 6rem;
  }

  .admin-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2rem;
    align-items: end;
    border-top: var(--line-strong) solid var(--color-line-3);
    border-bottom: var(--line-std) solid var(--color-line-3);
    padding: 2rem 0;
  }

  h1,
  h2,
  p {
    margin: 0;
  }

  h1 {
    color: var(--color-text-strong);
    font-size: 76px;
    letter-spacing: -0.035em;
  }

  .lede {
    max-width: 44rem;
    margin-top: 1rem;
    color: var(--color-text-muted);
  }

  .new-note {
    align-self: end;
  }

  .form-message {
    margin-top: 1rem;
    border: var(--line-thin) solid var(--color-error);
    color: var(--color-error);
    padding: 0.75rem 1rem;
  }

  .empty-state {
    display: grid;
    gap: 1rem;
    margin-top: 2rem;
    border-bottom: var(--line-std) solid var(--color-line-3);
    background: var(--color-surface-1);
    padding: 2rem;
  }

  .empty-state h2 {
    color: var(--color-text-strong);
    font-size: clamp(32px, 4vw, 40px);
  }

  .notes-table {
    margin-top: 2rem;
    border-top: var(--line-std) solid var(--color-line-3);
  }

  .table-head,
  .note-row {
    display: grid;
    grid-template-columns: 2rem minmax(14rem, 1fr) 6.5rem minmax(10rem, 17rem) 8rem 10.5rem;
    gap: 1rem;
    align-items: center;
  }

  .table-head {
    border-bottom: var(--line-thin) solid var(--color-line-2);
    color: var(--color-text-muted);
    font-size: 14.5px;
    padding: 0.75rem 0;
  }

  .note-row {
    min-height: 6.5rem;
    border-bottom: var(--line-std) solid var(--color-line-3);
    padding: 1.25rem 0;
  }

  .note-number,
  .published-date {
    color: var(--color-text-muted);
    font-size: 16px;
  }

  .note-title-block {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .note-title-block h2 {
    color: var(--color-text-strong);
    font-size: clamp(1.35rem, 2vw, 2rem);
    line-height: 1.1;
  }

  .note-title-block p {
    color: var(--color-text-muted);
    font-size: 14.5px;
  }

  .status-badge {
    width: fit-content;
    border: var(--line-thin) solid var(--color-warning);
    color: var(--color-warning);
    font-size: 14.5px;
    font-weight: 600;
    padding: 2px 8px;
  }

  .status-badge.published {
    border-color: var(--color-success);
    color: var(--color-success);
  }

  .index-state {
    display: grid;
    gap: 0.35rem;
    color: var(--color-text-muted);
    font-size: 14.5px;
    line-height: 1.4;
  }

  .index-state strong {
    font-size: 16px;
    font-weight: 400;
  }

  .index-state.warning strong {
    color: var(--color-warning);
    font-weight: 600;
  }

  .row-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  @media (max-width: 899px) {
    .admin-shell {
      padding-top: 28px;
    }

    h1 {
      font-size: 52px;
    }

    .admin-header {
      grid-template-columns: 1fr;
      align-items: start;
    }

    .new-note {
      width: fit-content;
    }

    .table-head {
      display: none;
    }

    .note-row {
      grid-template-columns: 2rem minmax(0, 1fr);
      gap: 0.75rem;
      align-items: start;
    }

    .status-badge,
    .index-state,
    .published-date,
    .row-actions {
      grid-column: 2;
    }
  }
</style>
