import { describe, expect, it, vi } from 'vitest';

vi.mock('./db', () => ({ db: {} }));

import { buildFixedSteer, buildNoteIndex, createLinkCheck } from './chat-steer';
import type { AnswerNode } from '$lib/utils/answer-words';
import { parseAnswer } from '$lib/utils/chat-markdown';

/** Where the links go that a visitor gets to see. */
const linksIn = (nodes: AnswerNode[]): string[] =>
  nodes.flatMap((node) => [
    ...(node.type === 'link' ? [node.href] : []),
    ...('children' in node ? linksIn(node.children) : []),
  ]);

const note = (slug: string, title: string, tags: string[] | null, rest = {}) => ({
  slug,
  title,
  tags,
  takeaway: null,
  category: null,
  publishedAt: null,
  ...rest,
});

const NOTES = [
  note('terminal', 'Terminal or App?', ['coding-agents', 'llm'], {
    category: 'tooling',
    takeaway: 'Terminals will  lose\nto [[secret-draft|apps]].',
    publishedAt: new Date('2026-09-18T00:00:00Z'),
  }),
  note('integration', 'The Agent Integration Problem', ['agents', 'mcp', 'containers']),
  note('persistent', 'Building Myself a Persistent Agent', ['agents', 'security', 'notes']),
  note('docs', 'Documentation [2026] | Agents', ['documentation', 'context-management']),
];

describe('buildNoteIndex', () => {
  it('lists every note with its metadata, one line each, and leaves out what a note lacks', () => {
    const index = buildNoteIndex(NOTES);

    expect(index).toMatch(/^Note index \(all 4 published notes, newest first\):\n\nTitle: Terminal or App\?/);
    expect(index).toContain(
      'Title: Terminal or App?\nSlug: terminal\nPublished: 2026-09-18\nCategory: tooling\n' +
        'Tags: coding-agents, llm\nWhat it is about (not evidence): Terminals will lose to apps.\n\n' +
        'Title: The Agent Integration Problem\nSlug: integration\nTags: agents, mcp, containers\n\n',
    );
  });

  it('never carries anything else a note row might hold', () => {
    const row = { ...NOTES[0], body: 'The whole body.', chunkText: 'A passage.', embedding: [0.5] };
    expect(buildNoteIndex([row])).toBe(buildNoteIndex([NOTES[0]]));
  });
});

describe('buildFixedSteer', () => {
  const NOTHING_CLOSE =
    "I couldn't find a note of mine that covers that, or one close enough to point you to.";

  it('links the notes whose tags the question names, best match first', () => {
    expect(buildFixedSteer('Does agent security matter?', NOTES)).toBe(
      "I couldn't find a note of mine that covers that. The closest I can see are " +
        '[[persistent|Building Myself a Persistent Agent]] and [[integration|The Agent Integration Problem]].',
    );
    expect(buildFixedSteer('Is MCP any good?', NOTES)).toBe(
      "I couldn't find a note of mine that covers that. The closest I can see is " +
        '[[integration|The Agent Integration Problem]].',
    );
  });

  it('links three notes at most', () => {
    const many = Array.from({ length: 5 }, (_, i) => note(`n${i}`, `N${i}`, ['agents']));
    expect(buildFixedSteer('agents?', many)).toContain('are [[n0|N0]], [[n1|N1]] and [[n2|N2]].');
  });

  it('writes a title with brackets as a link that still works', () => {
    const reply = buildFixedSteer('documentation', NOTES);
    expect(linksIn(parseAnswer(reply))).toEqual(['/notes/docs']);
    expect(reply).toContain('|Documentation 2026 Agents]].');
  });

  it.each([
    'What is the best pasta recipe?',
    // Only part of the tag "context-management".
    'How do you handle project management?',
    // Everyday words from a title.
    'What building materials last longest?',
    // The tag "notes" says nothing about a question that asks for a note.
    'Do you have a note about pasta?',
    '?',
  ])('says nothing is close rather than naming a wrong note: %s', (question) => {
    expect(buildFixedSteer(question, NOTES)).toBe(NOTHING_CLOSE);
  });

  it('works with nothing published', () => {
    expect(buildFixedSteer('agents', [])).toBe(NOTHING_CLOSE);
  });
});

describe('createLinkCheck', () => {
  const check = (reply: string, size = reply.length || 1) => {
    const checkLinks = createLinkCheck(NOTES);
    let checked = '';
    for (let i = 0; i < reply.length; i += size) checked += checkLinks(reply.slice(i, i + size));
    return checked + checkLinks('', true);
  };

  it.each([
    ['[[terminal|Terminal or App?]]', '[[terminal|Terminal or App?]]'],
    ['[[terminal]]', '[[terminal|Terminal or App?]]'],
    ['[[ Terminal | my take ]]', '[[terminal|my take]]'],
    ['[my take](/notes/terminal)', '[[terminal|my take]]'],
    ['See [[made-up|A Made-up Note]].', 'See A Made-up Note.'],
    ['See [[made-up]].', 'See made-up.'],
    ['See [this](/notes/made-up).', 'See this.'],
    ['See [this](https://example.com) or [that](/how-it-works).', 'See this or that.'],
    ['Plain [sic] text, a[0] and ]] too.', 'Plain sic text, a0 and  too.'],
    ['Cut off in [[terminal|Term', 'Cut off in '],
    ['Ends in [sic]', 'Ends in sic'],
    ['[[terminal\n|x]]', 'terminal\n|x'],
  ])('turns %j into %j, however the text is split', (reply, expected) => {
    for (let size = 1; size <= reply.length; size += 1) expect(check(reply, size)).toBe(expected);
  });

  it('leaves nothing the chat would turn into a link to an unknown note', () => {
    const tricks = [
      '[a [b](/notes/made-up)](/notes/made-up)',
      '[[[made-up|x]]]',
      '[[terminal|a]](/notes/made-up)',
      '[[made-up|[[terminal|x]]]]',
      '[[x|[]]made-up|y]]',
      `[[made-up|${'long '.repeat(100)}]]`,
      `[${'long '.repeat(100)}](/notes/made-up)`,
    ];
    for (const trick of tricks) {
      for (const size of [1, 2, 7, trick.length]) {
        const hrefs = linksIn(parseAnswer(check(trick, size)));
        expect(hrefs.filter((href) => href !== '/notes/terminal'), trick).toEqual([]);
      }
    }
  });

  it('holds back only a link that is not finished', () => {
    const checkLinks = createLinkCheck(NOTES);
    expect(checkLinks('Closest is [[termi')).toBe('Closest is ');
    expect(checkLinks('nal|this]], and')).toBe('[[terminal|this]], and');
    expect(checkLinks(' more [')).toBe(' more ');
    expect(checkLinks('x'.repeat(400))).toBe('x'.repeat(400));
  });
});
