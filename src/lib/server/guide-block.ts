import { encodeText, readAnswerText } from './answer-stream';

// The line that the guide's model writes before its answer, to choose what the site opens:
//
//   <<<{"covered":true,"open":"bfr/scaling","links":["bfr-site"]}>>>
//   The answer.
//
// It comes first because the site should open something while the answer is still being read. The
// visitor never sees it, or anything else that looks like it. guide-actions.ts checks what is in it.

/** None of these belong in an answer of a few sentences, so whatever starts like this is a block. */
const START = /<<<|```|\{/;
/** The end of a text that could still become a start. */
const POSSIBLE_START = /(?:<{1,2}|`{1,2})$/;
/** What may stand before a block's bracket: a fence with its language, the marker, or both. */
const BEFORE_JSON = /^(?:[<`][ \t]*\w*\s*)*\{/;
const POSSIBLY_BEFORE_JSON = /^(?:[<`][ \t]*\w*\s*)+$/;
const AFTER_JSON = /^(?:\s|>|```)*/;
/**
 * Where a block that never closes its bracket gives way to the answer: at its end mark, or at a line that
 * starts with words. `covered: true` on a line of its own is still the block.
 */
const BROKEN_OFF = />>>\s*|\n\s*(?=[^\s"{}[\]:,<>`]+[ ,.]+[^\s:])/u;

export type GuideAnswer = {
  /** What the visitor may read. It only ever grows as more is written. */
  text: string;
  /** The block that came before the text, as it was written. A later one is hidden and has no effect. */
  block: string | null;
};

/** Takes the blocks out of what the model has written so far. */
export function readGuideAnswer(written: string, isEnd = false): GuideAnswer {
  let text = '';
  let block: string | null = null;
  let rest = written;

  while (rest) {
    const start = rest.search(START);
    if (start < 0) {
      text += isEnd ? rest : rest.replace(POSSIBLE_START, '');
      break;
    }
    text += rest.slice(0, start);
    rest = rest.slice(start);
    const end = findEnd(rest);
    // Not finished yet. If this is the end, it was cut off.
    if (end === null) break;
    if (!text.trim()) block ??= rest.slice(0, end);
    rest = rest.slice(end);
  }
  // Space waits for the words after it, so none is left where a block was.
  return { text: text.trim(), block };
}

/** The length of the block at the start of `text`, with its closing marks. Null when it isn't over. */
function findEnd(text: string): number | null {
  const opening = BEFORE_JSON.exec(text)?.[0].length;
  if (opening === undefined) {
    if (POSSIBLY_BEFORE_JSON.test(text)) return null;
    // A fence around the answer itself, or a marker with something else after it.
    const line = />>>\s*|\n\s*/.exec(text);
    return line && line.index + line[0].length;
  }

  let depth = 1;
  let isString = false;
  const broken = BROKEN_OFF.exec(text.slice(opening));
  const limit = broken ? opening + broken.index : text.length;
  for (let i = opening; i < limit; i += 1) {
    const character = text[i];
    if (isString) {
      if (character === '\\') i += 1;
      else if (character === '"') isString = false;
    } else if (character === '"') isString = true;
    else if (character === '{') depth += 1;
    else if (character === '}') depth -= 1;
    if (depth === 0) return i + 1 + (AFTER_JSON.exec(text.slice(i + 1))?.[0].length ?? 0);
  }
  return broken && limit + broken[0].length;
}

/** What a block says, or null when it can't be read. */
export function parseBlock(block: string | null): Record<string, unknown> | null {
  const json = /\{[^]*?(?=[\s>`]*$)/.exec(block ?? '')?.[0];
  if (!json) return null;
  // Small models tend to leave out the last bracket.
  for (const attempt of [json, `${json}}`, `${json}]}`]) {
    try {
      return JSON.parse(attempt) as Record<string, unknown>;
    } catch {
      // Try the next one.
    }
  }
  return null;
}

/**
 * The model's stream without its blocks. `onBlock` gets the one that came first, before any text goes
 * out, and null when there was none.
 */
export function hideGuideBlocks(
  written: ReadableStream<Uint8Array>,
  onBlock: (block: string | null) => void,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  let soFar = '';
  let sent = 0;
  const send = (controller: TransformStreamDefaultController<Uint8Array>, isEnd = false) => {
    const { text, block } = readGuideAnswer(soFar, isEnd);
    if (text.length <= sent) return;
    if (sent === 0) onBlock(block);
    controller.enqueue(encodeText(text.slice(sent)));
    sent = text.length;
  };

  return written.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      // Every chunk from the adapter is a whole event.
      transform(chunk, controller) {
        soFar += readAnswerText(decoder.decode(chunk));
        send(controller);
      },
      flush: (controller) => send(controller, true),
    }),
  );
}
