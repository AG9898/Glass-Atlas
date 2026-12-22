export interface WikiLink {
  slug: string;
  text: string;
  raw: string;
}

// Matches [[slug]] and [[slug|display text]]
const WIKI_LINK_RE = /\[\[([^\]]+)\]\]/g;

export function parseWikiLinks(body: string): WikiLink[] {
  const links: WikiLink[] = [];
  for (const match of body.matchAll(WIKI_LINK_RE)) {
    const inner = match[1];
    const pipe = inner.indexOf('|');
    if (pipe === -1) {
      links.push({ slug: inner.trim(), text: inner.trim(), raw: match[0] });
    } else {
      links.push({
        slug: inner.slice(0, pipe).trim(),
        text: inner.slice(pipe + 1).trim(),
        raw: match[0],
      });
    }
  }
  return links;
}

// Converts wiki-link syntax to markdown links (resolved) or styled spans (unresolved).
// Call with the set of slugs that currently exist in the DB.
export function renderWikiLinks(body: string, resolvedSlugs: Set<string>): string {
  return body.replace(WIKI_LINK_RE, (_match, inner) => {
    const pipe = inner.indexOf('|');
    const slug = pipe === -1 ? inner.trim() : inner.slice(0, pipe).trim();
    const text = pipe === -1 ? inner.trim() : inner.slice(pipe + 1).trim();
    if (resolvedSlugs.has(slug)) {
      return `[${text}](/notes/${slug})`;
    }
    return `<span class="wiki-link-missing" title="Note not yet written">${text}</span>`;
  });
}

/** Replaces each wiki-link with its display text, for plain-text excerpts. */
export function stripWikiLinks(body: string): string {
  return parseWikiLinks(body).reduce((result, { raw, text }) => result.replace(raw, () => text), body);
}

type MdastNode = {
  type: string;
  value?: string;
  url?: string;
  children?: MdastNode[];
  data?: { noteSlug: string };
};

/**
 * Remark plugin that turns wiki-links into link nodes. Works on text nodes only,
 * so `[[...]]` inside code spans and fences is left alone.
 *
 * Reads the slug -> title map from `file.data.noteTitles`. A link without
 * display text shows the note's title; a link to an unknown slug becomes
 * plain text. `data.noteSlug` marks the link nodes made here.
 */
export function remarkWikiLinks() {
  return (tree: unknown, file: { data: Record<string, unknown> }): void => {
    const { noteTitles } = file.data;
    linkifyChildren(tree as MdastNode, noteTitles instanceof Map ? noteTitles : new Map());
  };
}

function linkifyChildren(node: MdastNode, noteTitles: ReadonlyMap<string, string>): void {
  if (!node.children || node.type === 'link' || node.type === 'linkReference') return;

  node.children = node.children.flatMap((child) => {
    if (child.type === 'text' && child.value) return linkifyText(child.value, noteTitles) ?? [child];
    linkifyChildren(child, noteTitles);
    return [child];
  });
}

/** Splits text around its wiki-links, or returns null when it has none. */
function linkifyText(value: string, noteTitles: ReadonlyMap<string, string>): MdastNode[] | null {
  const links = parseWikiLinks(value);
  if (links.length === 0) return null;

  const nodes: MdastNode[] = [];
  let cursor = 0;
  for (const { slug, text, raw } of links) {
    const start = value.indexOf(raw, cursor);
    if (start > cursor) nodes.push({ type: 'text', value: value.slice(cursor, start) });
    cursor = start + raw.length;

    const title = noteTitles.get(slug);
    const written = raw.includes('|') ? text : '';
    const label: MdastNode = { type: 'text', value: written || (title ?? slug) };
    nodes.push(
      title === undefined
        ? label
        : { type: 'link', url: `/notes/${slug}`, children: [label], data: { noteSlug: slug } },
    );
  }
  if (cursor < value.length) nodes.push({ type: 'text', value: value.slice(cursor) });
  return nodes;
}
