// How a note's Markdown is read, shared by the public renderer and anything that points into a note.
// Client-safe. Section ids are only right if both use this.
import { unified } from 'unified';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { remarkInlineMediaEmbeds } from './inline-media';
import { slugify } from './slugify';
import { remarkWikiLinks, stripWikiLinks } from './wiki-links';

export type NoteNode = {
  type: string;
  value?: string;
  depth?: number;
  /** On lists: whether they are numbered, and the first number. */
  ordered?: boolean | null;
  start?: number | null;
  children?: NoteNode[];
  position?: { start: { line: number }; end: { line: number } };
  data?: { noteSlug?: string; hProperties?: Record<string, unknown> };
};

/** A stretch of text that is one thing to the reader: a link or a piece of code. */
export type TextSpan = { start: number; end: number; noteSlug?: string };

/**
 * The Markdown half of every note pipeline. Call it (`noteMarkdown()`) to add more steps.
 * `file.data.noteTitles` holds the notes that wiki-links may point to.
 */
export const noteMarkdown = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkSectionIds) // before wiki-links, so publishing or renaming a linked note can't change an id
  .use(remarkWikiLinks)
  .use(remarkInlineMediaEmbeds)
  .freeze();

/** Reads a note's Markdown. `noteTitles` holds the published notes, which are the ones links may show. */
export function parseNote(markdown: string, noteTitles: ReadonlyMap<string, string>): NoteNode {
  return noteMarkdown.runSync(noteMarkdown.parse(markdown), {
    value: markdown,
    data: { noteTitles },
  }) as NoteNode;
}

/** A heading in a note. `/notes/{slug}#{id}` goes to it. */
export type NoteHeading = { id: string; title: string; depth: number };

/**
 * Lists a note's headings in order, without empty ones or ones inside quotes and lists.
 * `hasOpening` says whether anything comes before the first of them.
 */
export function readHeadings(
  markdown: string,
  noteTitles: ReadonlyMap<string, string>,
): { headings: NoteHeading[]; hasOpening: boolean } {
  const blocks = parseNote(markdown, noteTitles).children ?? [];
  const headings = blocks
    .filter(({ type }) => type === 'heading')
    .map((node) => ({
      id: String(node.data?.hProperties?.id),
      title: readText(node).text,
      depth: node.depth ?? 1,
    }))
    .filter(({ title }) => title);
  return { headings, hasOpening: blocks.length > 0 && blocks[0].type !== 'heading' };
}

/** Reads the text a visitor sees in a paragraph, heading or table cell, on one line. */
export function readText(block: NoteNode): { text: string; spans: TextSpan[] } {
  let text = '';
  const spans: TextSpan[] = [];

  const read = (node: NoteNode) => {
    const start = text.length;
    if (node.type === 'text' || node.type === 'inlineCode') {
      const value = (node.value ?? '').replace(/\s+/g, ' ');
      text += text === '' || text.endsWith(' ') ? value.trimStart() : value;
    } else if (node.type === 'break') {
      text = `${text.trimEnd()} `;
    }
    node.children?.forEach(read);
    if (node.type === 'link' || node.type === 'inlineCode') {
      spans.push({ start, end: text.length, noteSlug: node.data?.noteSlug });
    }
  };
  read(block);
  return { text: text.trimEnd(), spans };
}

/**
 * Remark plugin that gives every heading an id made from its words. The prefix keeps ids clear of
 * the page's own, such as `note-title`. A repeated heading gets `-2`, `-3` and so on.
 */
function remarkSectionIds() {
  return (tree: unknown): void => {
    const used = new Set<string>();
    const visit = (node: NoteNode) => {
      if (node.type === 'heading') {
        const base = `section-${slugify(stripWikiLinks(readText(node).text))}`.replace(/-$/, '');
        let id = base;
        for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
        used.add(id);
        node.data = { ...node.data, hProperties: { ...node.data?.hProperties, id } };
      }
      node.children?.forEach(visit);
    };
    visit(tree as NoteNode);
  };
}
