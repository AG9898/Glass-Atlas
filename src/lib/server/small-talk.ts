// Messages that need no evidence and no model. The chat and the guide have their own replies to them.

export type SocialIntent = 'greeting' | 'thanks' | 'howItWorks' | 'capabilities' | 'identity';

export function normalizeMessage(message: string): string {
  return message.trim().toLowerCase();
}

/**
 * Small talk, as whole phrases. A phrase inside a longer question proves nothing: "What are you" also
 * starts "What are your thoughts on agents?". One that is missed here only goes on to the model.
 */
const SOCIAL_PHRASES: readonly [SocialIntent, RegExp][] = [
  ['greeting', /^(hi|hello|hey|yo|good (morning|afternoon|evening))$/],
  ['thanks', /^(thanks|thank you|thx|ty)$/],
  ['howItWorks', /^(what does this (site|chat) do|what is this (site|chat)( for)?|what is this chat about)$/],
  ['capabilities', /^(what can you do|how can you help)( for me| me)?$|^what should i ask( you)?( about)?$/],
  ['identity', /^(who|what) are you( exactly)?$/],
];

/** Every sentence of the message has to be small talk. The last one decides the reply. */
export function detectSocialIntent(message: string): SocialIntent | null {
  const sentences = normalizeMessage(message)
    .split(/[.,!?]+|\band\b/)
    .map((sentence) => sentence.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  const intents = sentences.map(
    (sentence) => SOCIAL_PHRASES.find(([, phrase]) => phrase.test(sentence))?.[0] ?? null,
  );
  return intents.includes(null) ? null : (intents.pop() ?? null);
}
