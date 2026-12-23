import { SUGGESTED_CHAT_PROMPT } from '$lib/utils/chat-format';

/**
 * Questions to try. Each one finds notes that answer it: run a new one through `npm run chat:audit`
 * before adding it. The last has a reply the author wrote.
 */
export const SUGGESTED_QUESTIONS: readonly string[] = [
  'How do your notes on agents connect to each other?',
  'Why does documentation matter for AI agents?',
  'What inspired you to start this site?',
  'How has your thinking about agents changed over time?',
  SUGGESTED_CHAT_PROMPT,
];

/**
 * About the note on screen. The server knows both: the first is answered from the note itself, and the
 * second goes by the author's links, so it needs some.
 */
export const noteQuestions = (hasLinks: boolean): readonly string[] => [
  'What is this note about?',
  ...(hasLinks ? ['What should I read after this one?'] : []),
];
