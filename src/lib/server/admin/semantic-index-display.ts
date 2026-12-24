import type { Note } from '$lib/server/db/notes';

export type SemanticIndexDisplayState = 'current' | 'pending' | 'stale' | 'failed';

export type SemanticIndexDisplay = {
  state: SemanticIndexDisplayState;
  label: string;
  summary: string;
  detail: string | null;
  showWarning: boolean;
};

export function getSemanticIndexDisplay(note: Pick<
  Note,
  'semanticIndexStatus' | 'semanticIndexError' | 'semanticIndexSourceUpdatedAt' | 'updatedAt'
>): SemanticIndexDisplay {
  if (note.semanticIndexStatus === 'failed') {
    return {
      state: 'failed',
      label: 'Indexing failed',
      summary: 'The chat leaves this note out, because indexing it failed. Save it again to retry.',
      detail: note.semanticIndexError,
      showWarning: true,
    };
  }

  if (note.semanticIndexStatus === 'pending') {
    return {
      state: 'pending',
      label: 'Not indexed yet',
      summary: 'The chat leaves this note out until it is indexed. Saving it again does that.',
      detail: null,
      showWarning: true,
    };
  }

  if (isSemanticIndexStale(note.semanticIndexSourceUpdatedAt, note.updatedAt)) {
    return {
      state: 'stale',
      label: 'Index out of date',
      summary: 'The chat leaves this note out until it is indexed. Saving it again does that.',
      detail: null,
      showWarning: true,
    };
  }

  return {
    state: 'current',
    label: 'Indexed',
    summary: 'The chat reads this version once the note is published.',
    detail: null,
    showWarning: false,
  };
}

function isSemanticIndexStale(sourceUpdatedAt: Date | null, contentUpdatedAt: Date): boolean {
  if (!sourceUpdatedAt) return true;
  return sourceUpdatedAt.getTime() < contentUpdatedAt.getTime();
}
