import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown';

describe('renderMarkdown', () => {
  it('renders valid Mermaid fences as inline SVG diagrams', async () => {
    const html = await renderMarkdown(
      ['```mermaid', 'flowchart TD', '  A[AGENTS.md] --> B[docs/INDEX.md]', '```'].join('\n'),
    );

    expect(html).toContain('mermaid-diagram');
    expect(html).toContain('<svg');
    expect(html).not.toContain('unhighlighted-code-source');
  });

  it('renders invalid Mermaid fences as a readable fallback instead of throwing', async () => {
    const html = await renderMarkdown(
      ['```mermaid', 'flowchart TD', '  A[Start --> B[[End', '```'].join('\n'),
    );

    expect(html).toContain('unhighlighted-code-source');
    expect(html).toContain('data-language="mermaid"');
    expect(html).toContain('Start --> B[[End');
    expect(html).not.toContain('<svg');
  });

  it('renders empty Mermaid fences as a readable fallback instead of throwing', async () => {
    const html = await renderMarkdown(['```mermaid', '```'].join('\n'));

    expect(html).toContain('unhighlighted-code-source');
    expect(html).toContain('data-language="mermaid"');
    expect(html).not.toContain('<svg');
  });

  it('renders plain-text fences as code blocks without failing Shiki highlighting', async () => {
    await expect(
      renderMarkdown(['```text', 'AGENTS.md / CLAUDE.md', '└── docs/DECISIONS.md', '```'].join('\n')),
    ).resolves.toContain('AGENTS.md / CLAUDE.md');
  });

  it('does not emit invalid undefined inline styles for unhighlighted fences', async () => {
    const html = await renderMarkdown(['```text', 'plain text', '```'].join('\n'));
    expect(html).not.toContain('undefined');
  });

  it('gives un-highlighted blocks a readable light foreground on the dark code background', async () => {
    // Plain ``` fences and fallback fences produce no token spans, so without a
    // default foreground their text inherits the page body color and renders
    // dark-on-dark over the Shiki background.
    for (const md of [
      '```\nln -sf AGENTS.md CLAUDE.md\n```',
      '```text\nplain text block\n```',
    ]) {
      const html = await renderMarkdown(md);
      expect(html).toMatch(/<pre style="background: #1E1E1E; color: #D4D4D4">/);
    }
  });

  it('rewrites the theme default-token black to a readable foreground', async () => {
    // The legacy dark_plus theme emits its default token color as #000000,
    // which is unreadable on the dark code background.
    const html = await renderMarkdown('```bash\nln -sf AGENTS.md CLAUDE.md\n```');
    expect(html).not.toContain('#000000');
    expect(html).toContain('#D4D4D4');
  });

  describe('wiki-links', () => {
    const titles = new Map([['the-loop', 'The Loop Is the Skill']]);

    it('links to known notes, using the title when no display text is given', async () => {
      const html = await renderMarkdown('A [[the-loop|Ralph loop]], see [[the-loop]].', titles);
      expect(html).toBe(
        '<p>A <a href="/notes/the-loop">Ralph loop</a>, see <a href="/notes/the-loop">The Loop Is the Skill</a>.</p>',
      );
    });

    it('renders links to unknown notes as plain text', async () => {
      const html = await renderMarkdown('See [[a-draft|my draft]] and [[other]].', titles);
      expect(html).toBe('<p>See my draft and other.</p>');
    });

    it('uses the title when the display text is empty', async () => {
      expect(await renderMarkdown('[[the-loop|]]', titles)).toBe(
        '<p><a href="/notes/the-loop">The Loop Is the Skill</a></p>',
      );
    });

    it('links inside emphasis and lists but leaves code untouched', async () => {
      const html = await renderMarkdown(
        ['- *see [[the-loop]]*', '- `[[the-loop]]`', '', '```', '[[the-loop]]', '```'].join('\n'),
        titles,
      );
      expect(html.match(/<a /g)).toHaveLength(1);
      expect(html).toContain('<code>[[the-loop]]</code>');
      expect(html.match(/\[\[the-loop\]\]/g)).toHaveLength(2);
    });

    it('does not carry one call\'s titles into the next', async () => {
      await renderMarkdown('[[the-loop]]', titles);
      expect(await renderMarkdown('[[the-loop]]')).toBe('<p>the-loop</p>');
    });
  });

  it('tints links to notes when it knows their topics, and nothing else', async () => {
    const html = await renderMarkdown(
      '[[the-loop]] [by hand](/notes/the-loop#section-one) [all](/notes) [out](https://example.com)',
      new Map([['the-loop', 'The Loop']]),
      new Map([['the-loop', 'tooling']]),
    );
    const links = html.match(/<a [^>]*>/g) ?? [];
    expect(links).toHaveLength(4);
    expect(links.map((link) => link.includes('class="note-link" style="--g: var(--topic-'))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it('puts a table in a named box that can scroll and take focus', async () => {
    const html = (await renderMarkdown('| A | B |\n|---|--:|\n| 1 | 2 |')).trim();
    expect(html).toMatch(
      /^<div class="table-scroll" tabindex="0" role="group" aria-label="Table"><table>[\s\S]*<\/table><\/div>$/,
    );
  });

  describe('heading ids', () => {
    const ids = async (markdown: string, titles?: Map<string, string>) =>
      [...(await renderMarkdown(markdown, titles)).matchAll(/<h[1-6] id="([^"]*)"/g)].map(([, id]) => id);

    it('makes each id from the heading words', async () => {
      expect(await ids("# One\n\nTwo\n---\n\n### Isn't it `npm run` *fun*, C++? ##")).toEqual([
        'section-one',
        'section-two',
        'section-isnt-it-npm-run-fun-c',
      ]);
    });

    it('keeps repeated headings apart, even when a number is already taken', async () => {
      expect(await ids('## Setup\n\n## Setup 2\n\n## Setup\n\n## setup!')).toEqual([
        'section-setup',
        'section-setup-2',
        'section-setup-3',
        'section-setup-4',
      ]);
    });

    it('still gives an id to a heading with no usable letters', async () => {
      expect(await ids('## ???\n\n## 上下文\n\n##')).toEqual(['section', 'section-2', 'section-3']);
    });

    it('does not change when a linked note is published or renamed', async () => {
      const heading = '## After [[the-loop]] and [[the-loop|that loop]]';
      const expected = ['section-after-the-loop-and-that-loop'];
      expect(await ids(heading)).toEqual(expected);
      expect(await ids(heading, new Map([['the-loop', 'The Loop Is the Skill']]))).toEqual(expected);
    });

    it('ignores heading-like lines in code', async () => {
      expect(await ids('```bash\n# install\n## Setup\n```\n\n    # indented\n\n## Setup')).toEqual([
        'section-setup',
      ]);
    });
  });

  describe('code block controls', () => {
    it('wraps a highlighted fence in a code-block panel with a language label', async () => {
      const html = await renderMarkdown('```ts\nconst x = 1;\n```');

      expect(html).toContain('class="ga-code-block"');
      expect(html).toContain('class="ga-code-block__header"');
      expect(html).toContain('<span class="ga-code-block__lang">TypeScript</span>');
      expect(html).toContain('class="ga-code-block__body"');
      expect(html).toContain('data-role="copy"');
      expect(html).toContain('data-role="wrap-toggle"');
      expect(html).not.toContain('ga-code-block__filename');
    });

    it('shows a language it has no name for as written', async () => {
      const html = await renderMarkdown('```rust\nfn main() {}\n```');
      expect(html).toContain('<span class="ga-code-block__lang">rust</span>');
    });

    it('omits the language label when no language is known', async () => {
      const html = await renderMarkdown('```\nplain fenced text\n```');

      expect(html).toContain('class="ga-code-block"');
      expect(html).not.toContain('ga-code-block__lang');
    });

    it('renders a filename label when the fence meta includes filename="..."', async () => {
      const html = await renderMarkdown('```ts filename="app.ts"\nconst x = 1;\n```');

      expect(html).toContain('<span class="ga-code-block__lang">TypeScript</span>');
      expect(html).toContain('<span class="ga-code-block__filename">app.ts</span>');
      // The raw code text is unaffected by the metadata — no meta string leaks into it.
      expect(html).toContain('const');
      expect(html).not.toContain('filename=&quot;app.ts&quot;');
    });

    it('gives plaintext-fallback and failed-Mermaid-fallback blocks controls too', async () => {
      const plaintext = await renderMarkdown('```text\nplain text block\n```');
      expect(plaintext).toContain('class="ga-code-block"');
      expect(plaintext).toContain('<span class="ga-code-block__lang">Text</span>');
      expect(plaintext).toContain('data-role="copy"');

      const badMermaid = await renderMarkdown(
        ['```mermaid', 'flowchart TD', '  A[Start --> B[[End', '```'].join('\n'),
      );
      expect(badMermaid).toContain('class="ga-code-block"');
      expect(badMermaid).toContain('<span class="ga-code-block__lang">Mermaid</span>');
      expect(badMermaid).toContain('data-role="copy"');
    });

    it('does not wrap a successfully rendered Mermaid diagram in code-block controls', async () => {
      const html = await renderMarkdown(
        ['```mermaid', 'flowchart TD', '  A[AGENTS.md] --> B[docs/INDEX.md]', '```'].join('\n'),
      );
      expect(html).toContain('mermaid-diagram');
      expect(html).not.toContain('ga-code-block');
    });
  });
});
