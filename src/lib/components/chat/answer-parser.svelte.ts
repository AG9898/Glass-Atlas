// The Markdown reader for answers. It is large, so it loads with the first answer, not with the page.
import { readPlain, type AnswerNode } from '$lib/utils/answer-words';
import type { Exchange } from './conversation.svelte';

let parser = $state.raw<typeof import('$lib/utils/chat-markdown')>();

/** Gets the reader ready. Until it is, an answer shows as plain text. */
export async function loadAnswerParser(): Promise<void> {
  try {
    parser ??= await import('$lib/utils/chat-markdown');
  } catch {
    // Offline. The next answer tries again.
  }
}

/** All there is of an answer. Until it is complete, what is half written in it isn't shown as marks. */
export function readAnswer({ text, state }: Pick<Exchange, 'text' | 'state'>): AnswerNode[] {
  if (!text) return [];
  try {
    return parser?.parseAnswer(text, state !== 'done') ?? readPlain(text);
  } catch {
    return readPlain(text);
  }
}
