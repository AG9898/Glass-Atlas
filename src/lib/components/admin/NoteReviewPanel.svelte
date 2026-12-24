<script lang="ts">
  import { NoteReviewError, streamNoteReview } from '$lib/utils/note-review';

  type ReviewStatus = 'idle' | 'loading' | 'streaming' | 'success' | 'error';

  let { title, takeaway, body }: { title: string; takeaway: string; body: string } = $props();

  let reviewStatus = $state<ReviewStatus>('idle');
  let reviewOutput = $state('');
  let reviewError = $state('');

  let reviewInFlight = $derived(reviewStatus === 'loading' || reviewStatus === 'streaming');

  function hasRequiredFields(): boolean {
    return title.trim() !== '' && takeaway.trim() !== '' && body.trim() !== '';
  }

  function formatError(error: unknown): string {
    if (error instanceof NoteReviewError) {
      return error.message;
    }

    if (error instanceof Error && error.message.trim() !== '') {
      return error.message;
    }

    return 'The review didn’t work. Try again in a minute.';
  }

  async function runReview(): Promise<void> {
    if (reviewInFlight) return;

    reviewError = '';
    reviewOutput = '';

    if (!hasRequiredFields()) {
      reviewStatus = 'error';
      reviewError = 'The review needs a title, a takeaway and some text.';
      return;
    }

    reviewStatus = 'loading';

    try {
      await streamNoteReview(
        {
          title,
          takeaway,
          body,
        },
        {
          onStart: () => {
            reviewStatus = 'loading';
          },
          onChunk: (_token, aggregate) => {
            reviewStatus = 'streaming';
            reviewOutput = aggregate;
          },
          onComplete: (aggregate) => {
            reviewStatus = 'success';
            reviewOutput = aggregate;
          },
        },
      );
    } catch (error: unknown) {
      reviewStatus = 'error';
      reviewError = formatError(error);
    }
  }
</script>

<section class="review-card" aria-label="Manual note review">
  <p class="heading">Review</p>
  <p class="hint">An AI model comments on the title, takeaway and text as they are now, saved or not.</p>
  <button type="button" class="ga-btn ga-btn-ghost ga-btn-lg review-button" onclick={runReview} disabled={reviewInFlight}>
    {#if reviewInFlight}
      Reviewing…
    {:else}
      Run review
    {/if}
  </button>

  {#if reviewStatus === 'loading' || reviewStatus === 'streaming'}
    <p class="review-state" role="status">The review is on its way.</p>
  {/if}

  {#if reviewError}
    <p class="review-error" role="alert">{reviewError}</p>
  {/if}

  {#if reviewOutput}
    <pre class="review-output" aria-live="polite">{reviewOutput}</pre>
  {/if}
</section>

<style>
  /* The same card as the editor pages' `.sidebar-card`, whose styles can't reach in here. */
  .review-card {
    display: grid;
    gap: 0.75rem;
    border: var(--line-std) solid var(--color-line-3);
    background: var(--color-bg);
    padding: 1.25rem;
  }

  .heading,
  .hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 16px;
  }

  .hint {
    font-size: 14.5px;
  }

  .review-state,
  .review-error,
  .review-output {
    margin: 0;
  }

  .review-state,
  .review-error {
    border: var(--line-thin) solid var(--color-line-2);
    font-size: 14.5px;
    font-weight: 600;
    padding: 0.65rem 0.75rem;
  }

  .review-state {
    color: var(--color-text-muted);
  }

  .review-error {
    border-color: var(--color-error);
    color: var(--color-error);
  }

  .review-output {
    overflow-x: auto;
    border: var(--line-thin) solid var(--color-line-2);
    background: var(--color-surface-1);
    color: var(--color-text);
    font-family: var(--site);
    font-size: 16px;
    line-height: 1.55;
    padding: 0.8rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
