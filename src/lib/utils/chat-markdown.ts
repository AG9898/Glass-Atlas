// Reads an answer's Markdown into a small tree that `AnswerText.svelte` turns into elements. No HTML is
// ever made from it: what the model writes can only become the nodes below.
//
// Load it with import(). The parser is large, and a visitor who never asks anything doesn't need it.
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { isSafeNoteSlug } from './chat-format';

export type AnswerNode =
  | { type: 'text' | 'inlineCode' | 'code'; value: string }
  | { type: 'break' | 'thematicBreak' }
  | { type: 'link'; href: string; children: AnswerNode[] }
  | { type: 'list'; start: number | null; children: AnswerNode[] }
  | {
      type:
        | 'paragraph'
        | 'heading'
        | 'strong'
        | 'emphasis'
        | 'delete'
        | 'blockquote'
        | 'listItem'
        | 'table'
        | 'tableRow'
        | 'tableCell';
      children: AnswerNode[];
    };

type MarkdownNode = {
  type: string;
  value?: string;
  alt?: string | null;
  url?: string;
  ordered?: boolean | null;
  start?: number | null;
  children?: MarkdownNode[];
};

const markdown = unified().use(remarkParse).use(remarkGfm).freeze();

/** Fenced code, even when it isn't finished. */
const FENCE = String.raw`^ {0,3}(?:\x60{3}|~~~)[\s\S]*?(?:^ {0,3}(?:\x60{3}|~~~)[ \t]*$|(?![\s\S]))`;
const CODE = new RegExp(String.raw`${FENCE}|\x60[^\x60\n]*\x60`, 'gm');
const WIKI_LINK = String.raw`\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]`;
/** Code comes first where both start at the same place, so a wiki-link inside it is left alone. */
const CODE_OR_LINK = new RegExp(`${CODE.source}|${WIKI_LINK}`, 'gm');

/** `isWriting` is for an answer that is still arriving: emphasis that has no end yet is shown as such. */
export function parseAnswer(answer: string, isWriting = false): AnswerNode[] {
  const source = linkNotes(answer);
  return readNodes((markdown.parse(isWriting ? closeEmphasis(source) : source) as MarkdownNode).children);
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

/** Ends the bold, italic or code that the last paragraph leaves open, so its marks don't flash by. */
function closeEmphasis(source: string): string {
  const lastCode = [...source.matchAll(CODE)].pop();
  // In a fence, everything is meant as it is written.
  if (lastCode && lastCode.index + lastCode[0].length === source.length && lastCode[0].includes('\n')) return source;
  const text = source.trimEnd();
  const paragraph = text.slice(text.lastIndexOf('\n\n') + 1).replace(/^\s*[*+-] /gm, '');
  if ((paragraph.match(/`/g)?.length ?? 0) % 2 === 1) return text.endsWith('`') ? text.slice(0, -1) : `${text}\``;

  const open: string[] = [];
  for (const [mark] of paragraph.replace(/`[^`]*`|\\./g, '').matchAll(/\*\*|\*/g)) {
    if (open[open.length - 1] === mark) open.pop();
    else open.push(mark);
  }
  let closed = text;
  for (const mark of open.reverse()) {
    // Marks with nothing after them yet are left out.
    closed = closed.endsWith(mark) ? closed.slice(0, -mark.length).trimEnd() : closed + mark;
  }
  return closed;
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
      case 'paragraph':
      case 'heading':
      case 'strong':
      case 'emphasis':
      case 'delete':
      case 'blockquote':
      case 'listItem':
      case 'table':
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
