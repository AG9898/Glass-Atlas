// The Markdown reader for answers. It is large, so it loads with the first answer, not with the page.
let parser = $state.raw<typeof import('$lib/utils/chat-markdown')>();

/** Gets the reader ready. Until it is, an answer shows as plain text. */
export async function loadAnswerParser(): Promise<void> {
  try {
    parser ??= await import('$lib/utils/chat-markdown');
  } catch {
    // Offline. The next answer tries again.
  }
}

export const answerParser = () => parser;
