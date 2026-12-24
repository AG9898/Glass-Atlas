// Reads an answer's Markdown into a small tree that `AnswerText.svelte` turns into elements. No HTML is
// ever made from it: what the model writes can only become the nodes below.
//
// Load it with import(). The parser is large, and a visitor who never asks anything doesn't need it.
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified, type Processor } from 'unified';
import type { AnswerNode } from './answer-words';
import { isSafeNoteSlug } from './chat-format';

type MarkdownNode = {
  type: string;
  value?: string;
  alt?: string | null;
  url?: string;
  ordered?: boolean | null;
  start?: number | null;
  children?: MarkdownNode[];
};

/**
 * Without the headings that are made by a line of dashes under them: such a line would change words that
 * are on screen already. It is a rule here, which is also what a model means by it.
 */
function noUnderlinedHeadings(this: Processor) {
  const data = this.data() as { micromarkExtensions?: unknown[] };
  (data.micromarkExtensions ??= []).push({ disable: { null: ['setextUnderline'] } });
}

const markdown = unified().use(remarkParse).use(remarkGfm).use(noUnderlinedHeadings).freeze();

/** Fenced code, even when it isn't finished. */
const FENCE = String.raw`^ {0,3}(?:\x60{3}|~~~)[\s\S]*?(?:^ {0,3}(?:\x60{3}|~~~)[ \t]*$|(?![\s\S]))`;
const CODE = new RegExp(String.raw`${FENCE}|\x60[^\x60\n]*\x60`, 'gm');
const WIKI_LINK = String.raw`\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]`;
/** Code comes first where both start at the same place, so a wiki-link inside it is left alone. */
const CODE_OR_LINK = new RegExp(`${CODE.source}|${WIKI_LINK}`, 'gm');

/**
 * `isUnfinished` is for an answer that is still arriving, or that was cut off. Marks that aren't
 * resolved yet are left out, and emphasis that has no end is shown as such. What is shown so far then
 * stays the same when more arrives.
 */
export function parseAnswer(answer: string, isUnfinished = false): AnswerNode[] {
  const source = linkNotes(answer);
  return readNodes((markdown.parse(isUnfinished ? resolveMarks(source) : source) as MarkdownNode).children);
}

/** `[[slug|Title]]` as a Markdown link, with every character of the title taken literally. */
function linkNotes(answer: string): string {
  return answer.replace(CODE_OR_LINK, (match, target?: string, words?: string) => {
    if (target === undefined) return match;
    const slug = target.trim().toLowerCase();
    const label = (words ?? target).trim().replace(/[!-/:-@[-`{-~]/g, '\\$&');
    return isSafeNoteSlug(slug) ? `[${label}](/notes/${slug})` : label;
  });
}

const FENCE_LINE = /^ {0,3}(?:\x60{3}|~~~)/;
/** The line under a table's heading. */
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|\s*$/;
/**
 * A last line that is only marks, or could still become them: a heading, a bullet, a number, a quote, a
 * rule, a fence with its language, or the start of a table's row.
 */
const UNDECIDED = /^\s*(?:>\s*)*(?:#{1,6}|[-+*]|\d{1,9}[.)]?|([-*_])(?:\s*\1)+|\x60{1,2}|~{1,2}|(?:\x60{3}|~~~).*|\|)?\s*$/;
/** Where a new item, heading, quote or row starts. Emphasis doesn't go on past it. */
const NEW_START = /\n(?=\s*(?:\n|(?:[-*+]|\d{1,9}[.)]|#{1,6}|>)\s|\|))/g;

/** Ends what the last words leave open, and leaves out marks that could still become something else. */
function resolveMarks(source: string): string {
  const lines = source.split('\n');
  const isInFence = lines.filter((line) => FENCE_LINE.test(line)).length % 2 === 1;
  const last = lines[lines.length - 1];
  if (isInFence && !FENCE_LINE.test(last)) {
    // Everything is meant as it is written, except the beginning of the fence's end.
    return /^ {0,3}[\x60~]{1,2}$/.test(last) ? lines.slice(0, -1).join('\n') : source;
  }
  if (!isInFence && FENCE_LINE.test(last)) return source;
  if (UNDECIDED.test(last)) lines.pop();

  // A row on its own is the heading of a table only if the line under it says so.
  const isRow = (line: string | undefined) => line !== undefined && /^\s*\|/.test(line);
  const countCells = (line: string) => line.trim().replace(/\\\||^\||\|$/g, '').split('|').length;
  const [first, second] = [lines.length - 2, lines.length - 1];
  if (isRow(lines[second]) && !isRow(lines[first])) lines.pop();
  else if (isRow(lines[first]) && !isRow(lines[first - 1])) {
    const isRule = TABLE_RULE.test(lines[second]) && countCells(lines[first]) === countCells(lines[second]);
    if (!isRule) lines.splice(first);
  }

  const text = lines.join('\n').trimEnd();
  const start = [...text.matchAll(NEW_START)].pop()?.index ?? 0;
  const resolved = text.slice(0, start) + closeEmphasis(text.slice(start));
  // Without its marks, the last line can be a bullet with nothing after it.
  const lastLine = resolved.lastIndexOf('\n') + 1;
  return UNDECIDED.test(resolved.slice(lastLine)) ? resolved.slice(0, lastLine) : resolved;
}

/** Ends the bold, italic, struck or code that a stretch of words leaves open. */
function closeEmphasis(source: string): string {
  let text = source.replace(/\\$/, '');
  /** The same length, with everything that is meant as it is written blotted out. */
  let marks = text.replace(/\x60[^\x60\n]*\x60|\\./g, ({ length }) => 'x'.repeat(length));
  let end = '';
  if ((marks.match(/\x60/g)?.length ?? 0) % 2 === 1) {
    const codeStart = marks.lastIndexOf('\x60');
    if (codeStart === marks.length - 1) text = text.slice(0, codeStart);
    else end = '\x60';
    marks = marks.slice(0, codeStart) + (end && 'x');
  }

  const open: string[] = [];
  for (const { 0: run, index } of marks.matchAll(/\*+|_+|~+/g)) {
    const before = marks[index - 1] ?? ' ';
    const after = marks[index + run.length];
    // As in snake_case, and in ~5.
    if (after !== undefined && run[0] === '_' && /\w/.test(before) && /\w/.test(after)) continue;
    if (after !== undefined && run[0] === '~' && run.length !== 2) continue;
    let left = run.length;
    while (/\S/.test(before) && open.length > 0 && run.startsWith(open[open.length - 1])) {
      if (open[open.length - 1].length > left) break;
      left -= open.pop()!.length;
    }
    if (left === 0) continue;
    // The last marks could be half of longer ones.
    if (after === undefined) text = text.slice(0, -left);
    else if (/\S/.test(after)) open.push(...(left > 2 ? [2, 1] : [left]).map((length) => run[0].repeat(length)));
  }
  return text.trimEnd() + end + open.reverse().join('');
}

function readNodes(nodes: MarkdownNode[] = []): AnswerNode[] {
  return nodes.flatMap((node): AnswerNode[] => {
    const value = node.value ?? '';
    switch (node.type) {
      case 'text':
      case 'inlineCode':
      case 'code':
        return [{ type: node.type, value }];
      case 'break':
      case 'thematicBreak':
        return [{ type: node.type }];
      case 'html':
        return [{ type: 'text', value }]; // shown as it was written
      case 'image':
      case 'imageReference':
        return node.alt ? [{ type: 'text', value: node.alt }] : [];
      case 'link': {
        const children = readNodes(node.children);
        const href = node.url ?? '';
        return isPageOfThisSite(href) ? [{ type: 'link', href, children }] : children;
      }
      case 'list':
        return [
          { type: 'list', start: node.ordered ? (node.start ?? 1) : null, children: readNodes(node.children) },
        ];
      case 'table': {
        // Every row has all its cells, also while it is being written.
        const columns = node.children?.[0]?.children?.length ?? 0;
        const rows = (node.children ?? []).map((row) => {
          const missing = Math.max(0, columns - (row.children?.length ?? 0));
          return { ...row, children: [...(row.children ?? []), ...Array<MarkdownNode>(missing).fill({ type: 'tableCell' })] };
        });
        return [{ type: 'table', children: readNodes(rows) }];
      }
      case 'paragraph':
      case 'heading':
      case 'strong':
      case 'emphasis':
      case 'delete':
      case 'blockquote':
      case 'listItem':
      case 'tableRow':
      case 'tableCell':
        return [{ type: node.type, children: readNodes(node.children) }];
      default:
        return readNodes(node.children);
    }
  });
}

/** The only links an answer can have. The server has checked that the note exists. */
function isPageOfThisSite(href: string): boolean {
  const slug = /^\/notes\/([^/]+)$/.exec(href)?.[1];
  return href === '/how-it-works' || (slug !== undefined && isSafeNoteSlug(slug));
}
