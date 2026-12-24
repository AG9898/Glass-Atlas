// An answer's text as a small tree, and the part of it to show while it arrives. The pace counts what
// there is to read, not the marks around it, so a mark never takes time or shows half.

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

/** These begin a new line. The rest is in one of them, or holds some. */
const LINES: readonly string[] = ['paragraph', 'heading', 'code', 'thematicBreak', 'tableCell'];

/** Everything there is to read, without marks, and with a line for each stretch of words. */
export function readWords(nodes: readonly AnswerNode[]): string {
  let words = '';
  let isFirst = true;
  const read = (node: AnswerNode) => {
    if (LINES.includes(node.type)) {
      if (!isFirst) words += '\n';
      isFirst = false;
    }
    if ('value' in node) words += node.value;
    else if ('children' in node) node.children.forEach(read);
    else if (node.type === 'break') words += '\n';
  };
  nodes.forEach(read);
  // An empty line at the end may still get words, or not be there at all.
  return words.replace(/\n+$/, '');
}

/**
 * The first `length` characters of `readWords()`, still in their elements. What shows whole stays the
 * same object, so that drawing it again can be skipped.
 */
export function cutAnswer(nodes: AnswerNode[], length = Infinity): AnswerNode[] {
  if (length === Infinity) return nodes;
  let at = 0;
  let isFirst = true;

  const cut = (node: AnswerNode): AnswerNode | null => {
    if (LINES.includes(node.type)) {
      if (!isFirst) at += 1;
      isFirst = false;
    }
    const start = at;
    if ('value' in node) {
      at += node.value.length;
      if (at <= length) return node;
      return start < length ? { ...node, value: node.value.slice(0, length - start) } : null;
    }
    if (!('children' in node)) {
      if (node.type === 'break') at += 1;
      return at <= length ? node : null;
    }

    // Only a cell can be empty and still take its place.
    if (node.children.length === 0 && node.type !== 'tableCell') return null;
    const cuts = node.children.map(cut);
    if (cuts.every((child, i) => child === node.children[i])) return start <= length ? node : null;
    if (cuts.every((child) => child === null)) return null;
    // A row has all its cells from the start, so that no column moves.
    const children =
      node.type === 'tableRow'
        ? cuts.map((cell): AnswerNode => cell ?? { type: 'tableCell', children: [] })
        : cuts.filter((child) => child !== null);
    return { ...node, children };
  };
  return nodes.map(cut).filter((node) => node !== null);
}

/** For when the Markdown reader isn't there: paragraphs of plain text, without the commonest marks. */
export function readPlain(answer: string): AnswerNode[] {
  return answer
    .replace(/\[\[(?:[^[\]|]*\|)?([^[\]]*)\]\]/g, '$1')
    .replace(/\[([^[\]]+)\]\([^()]*\)/g, '$1')
    .replace(/\*\*|`+|^#{1,6} /gm, '')
    .split(/\n{2,}/)
    .filter((value) => value.trim() !== '')
    .map((value) => ({ type: 'paragraph', children: [{ type: 'text', value }] }));
}
