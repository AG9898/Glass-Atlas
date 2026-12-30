import type { AnswerNote } from '$lib/utils/chat-components';
import { PORTFOLIO_ORIGIN } from '$lib/utils/portfolio-link';
import type { ChatMessage } from './ai/openrouter';
import type { SavedChatMessage } from './db/chat-messages';

const MAX_MESSAGES = 8;
const MAX_CHARACTERS = 6000;
const MAX_ANSWER_CHARACTERS = 800;

/** A question with the notes its answer used. */
export type PreviousQuestion = {
  question: string;
  notes: Pick<AnswerNote, 'slug' | 'title'>[];
};

export type Exchange = PreviousQuestion & {
  answer: string;
  /** For an answer that came from the portfolio, or led there: the page it was about. */
  portfolioUrl?: string;
};

/**
 * The end of a saved conversation, oldest first, within the limits above.
 * Works in whole exchanges, so it always starts with a visitor message.
 */
export function recentExchanges(messages: SavedChatMessage[]): Exchange[] {
  const exchanges: Exchange[] = [];
  let characters = 0;

  for (let i = messages.length - 1; i > 0 && exchanges.length < MAX_MESSAGES / 2; i -= 1) {
    const [asked, answered] = [messages[i - 1], messages[i]];
    if (asked.role !== 'user' || answered.role !== 'assistant') continue;
    i -= 1;

    const answer = shorten(answered.content);
    characters += asked.content.length + answer.length;
    if (characters > MAX_CHARACTERS) break;
    // Some models refuse a blank message.
    if (!asked.content.trim()) continue;
    const { extras } = answered;
    // An answer the guide gave came from the portfolio too. Its words say which page it was about.
    const { used, sources, portfolio } =
      extras && 'sources' in extras
        ? extras
        : { used: [], sources: [], portfolio: extras ? { url: `${PORTFOLIO_ORIGIN}/` } : undefined };
    const notes = used.length > 0 ? used : sources;
    exchanges.unshift({
      question: asked.content,
      answer,
      notes,
      ...(portfolio && notes.length === 0 && { portfolioUrl: portfolio.url }),
    });
  }
  return exchanges;
}

/** Exchanges as earlier turns for the model. */
export function toEarlierTurns(exchanges: Exchange[]): ChatMessage[] {
  return exchanges.flatMap(({ question, answer }) => [
    { role: 'user' as const, content: question },
    { role: 'assistant' as const, content: answer },
  ]);
}

function shorten(answer: string): string {
  if (answer.length <= MAX_ANSWER_CHARACTERS) return answer;
  // Never leaves half an emoji, which isn't valid text.
  const cut = answer.slice(0, MAX_ANSWER_CHARACTERS - 1).replace(/[\uD800-\uDBFF]$/, '');
  return `${cut}…`;
}

// ---------------------------------------------------------------------------
// Reading a question
// ---------------------------------------------------------------------------

/** Words that say nothing about a subject. A question made only of these needs its context. */
export const FILLER = new Set(
  `a an the and or but so if to of in on at for with from by as into about than then
  is are was were be been am do does did can ca could would will wo should have has had not no
  i me my you your we us our he she it its they them their this that these those
  what which who why how when where there here
  also too just only really actually very much many more most less some any all both other another else
  one ones first second third fourth fifth last next previous former latter same again above earlier
  yes yeah yep ok okay sure please thanks thank cool great nice interesting
  tell explain expand elaborate clarify describe summarise summarize summary say says said mean means
  give show go continue keep know work works like
  note notes post posts article page thing things point points part parts bit detail details
  example examples idea answer question reason`.split(/\s+/),
);

const REFERS_BACK = new RegExp(
  [
    String.raw`\b(it|its|that|those|these|they|them|former|latter|above|earlier|previous)\b`,
    String.raw`\bthis\b(?! (site|blog|website|chat|week|month|year)\b)`,
    String.raw`\b(first|second|third|fourth|fifth|last|other|next|same) (one|note|post|point|part|option|idea)s?\b`,
    String.raw`\byou (just )?(said|mentioned|meant)\b`,
  ].join('|'),
);

const SHORT_QUESTION_WORDS = 3;

/**
 * Whole questions, without punctuation. One with a subject of its own ("what should I read next about
 * documentation?") isn't here, because searching for the subject answers it better.
 */
const NEXT = String.raw`(next|after (this|that|it)( (one|note|post|article|page))?|from here)`;
const READ_NEXT = new RegExp(
  `^((ok|okay|so|and|thanks) )*(${[
    `(what|which (one|note|post|article)) (else )?(should|can|could|do) i read ${NEXT}`,
    `what (else )?(would|do) you (recommend|suggest)( i read| reading| to read) ${NEXT}`,
    `(what s |what is )?(what )?(next to read|to read ${NEXT})`,
    `where (should|do|can) i go ${NEXT}`,
  ].join('|')})( please)?$`,
);

export type QuestionReading = {
  /** Has words of its own to search for. "What about the second one?" doesn't. */
  hasTopic: boolean;
  /** Points at something said before: "that", "it", "the second one". */
  refersBack: boolean;
  isShort: boolean;
  /** Is about the note on the visitor's screen, if there is one. */
  asksAboutOpenNote: boolean;
  /** Asks which note to go on to, and nothing else. */
  asksWhatToReadNext: boolean;
};

export function readQuestion(question: string, hasPrevious: boolean): QuestionReading {
  const text = question.toLowerCase();
  const words = (text.match(/[\p{L}\p{N}]+(?:['’]\p{L}+)?/gu) ?? []).map((word) =>
    word.replace(/n?['’]\p{L}+$/u, ''),
  );
  const hasTopic = words.some((word) => !FILLER.has(word));

  return {
    hasTopic,
    refersBack: REFERS_BACK.test(text),
    isShort: words.length <= SHORT_QUESTION_WORDS,
    asksAboutOpenNote:
      /\bthis (note|post|article|page)\b/.test(text) ||
      (!hasTopic && (!hasPrevious || /\b(this|the (note|post|article|page))\b/.test(text))),
    asksWhatToReadNext: READ_NEXT.test(text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()),
  };
}
