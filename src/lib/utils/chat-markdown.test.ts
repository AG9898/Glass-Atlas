import { describe, expect, it } from 'vitest';
import { cutAnswer, readWords, type AnswerNode } from './answer-words';
import { parseAnswer } from './chat-markdown';

/** The tree as compact markup, so a test shows its whole result. */
function show(nodes: AnswerNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') return node.value;
      if ('value' in node) return `<${node.type}>${node.value}</>`;
      if (!('children' in node)) return `<${node.type}>`;
      const more = node.type === 'link' ? ` ${node.href}` : node.type === 'list' ? ` ${node.start}` : '';
      return `<${node.type}${more}>${show(node.children)}</>`;
    })
    .join('');
}
const read = (answer: string, isWriting = false) => show(parseAnswer(answer, isWriting));
const linksIn = (answer: string) => [...read(answer).matchAll(/<link ([^>]*)>/g)].map(([, href]) => href);

describe('parseAnswer', () => {
  it('reads paragraphs, lists, emphasis, code and tables', () => {
    expect(read('One **two** *three*.\n\n- `four`\n- five')).toBe(
      '<paragraph>One <strong>two</> <emphasis>three</>.</>' +
        '<list null><listItem><paragraph><inlineCode>four</></></><listItem><paragraph>five</></></>',
    );
    expect(read('3. Third\n4. Fourth')).toMatch(/^<list 3>/);
    expect(read('| a |\n|---|\n| b |')).toBe(
      '<table><tableRow><tableCell>a</></><tableRow><tableCell>b</></></>',
    );
    expect(read('```js\nlet a = "[[x|y]]";\n```')).toBe('<code>let a = "[[x|y]]";</>');
  });

  it('links notes by their title, whatever the title holds', () => {
    expect(read('See [[docs|Docs *are* `it` <b> & _more_]].')).toBe(
      '<paragraph>See <link /notes/docs>Docs *are* `it` <b> & _more_</>.</>',
    );
    expect(read('| a |\n|---|\n| [[docs|The Docs]] |')).toContain('<link /notes/docs>The Docs</>');
    expect(read('Read `[[docs|Docs]]`.')).toBe('<paragraph>Read <inlineCode>[[docs|Docs]]</>.</>');
    expect(linksIn('[How It Works](/how-it-works)')).toEqual(['/how-it-works']);
  });

  it.each([
    'https://example.com',
    '<https://example.com>',
    '[x](https://example.com)',
    '[x](//example.com)',
    '[x](/\\example.com)',
    '[x](javascript:alert(1))',
    '[x](JaVaScRiPt:alert(1))',
    '[x](data:text/html,hi)',
    '[x](/admin)',
    '[x](/notes/../admin)',
    '[x](/notes/a?b=c)',
    '[x](/how-it-works/../admin)',
    '[x][y]\n\n[y]: https://example.com',
    '[[../admin|x]]',
    '[[a" onclick="x|x]]',
    'me@example.com',
  ])('makes no link out of %j', (answer) => {
    expect(linksIn(answer)).toEqual([]);
  });

  it('shows HTML as text and an image as its description', () => {
    expect(read('Hi <img src=x onerror=alert(1)> there')).toBe(
      '<paragraph>Hi <img src=x onerror=alert(1)> there</>',
    );
    expect(parseAnswer('<script>alert(1)</script>')).toEqual([
      { type: 'text', value: '<script>alert(1)</script>' },
    ]);
    expect(read('![a cat](https://example.com/cat.png)')).toBe('<paragraph>a cat</>');
  });

  it.each([
    ['a **bold', '<paragraph>a <strong>bold</></>'],
    ['a **', '<paragraph>a</>'],
    ['a *b', '<paragraph>a <emphasis>b</></>'],
    ['a **b *c', '<paragraph>a <strong>b <emphasis>c</></></>'],
    ['a `co', '<paragraph>a <inlineCode>co</></>'],
    ['a `', '<paragraph>a </>'],
    ['- one\n- **tw', '<list null><listItem><paragraph>one</></><listItem><paragraph><strong>tw</></></></>'],
    ['**bold*', '<paragraph><strong>bold</></>'],
    ['**a `co', '<paragraph><strong>a <inlineCode>co</></></>'],
    ['an _aside', '<paragraph>an <emphasis>aside</></>'],
    ['a snake_case', '<paragraph>a snake_case</>'],
    ['~~old', '<paragraph><delete>old</></>'],
    ['2 * 3', '<paragraph>2 * 3</>'],
    ['One\n- **', '<paragraph>One</>'],
    ['One\n\n##', '<paragraph>One</>'],
    ['One\n\n1.', '<paragraph>One</>'],
    ['One\n\n```js', '<paragraph>One</>'],
    ['```\na\n``', '<code>a</>'],
    ['One\n\n| a | b |', '<paragraph>One</>'],
    ['One\n\n| a | b |\n|---|-', '<paragraph>One</>'],
    ['| a |\n|---|\n| **b', '<table><tableRow><tableCell>a</></><tableRow><tableCell><strong>b</></></></>'],
    ['Done **well**.', '<paragraph>Done <strong>well</>.</>'],
    ['```js\na ** b', '<code>a ** b</>'],
  ])('shows %j as finished while it is being written', (answer, expected) => {
    expect(read(answer, true).replace(/ <\/>/g, '</>')).toBe(expected.replace(/ <\/>/g, '</>'));
  });

  it('never loses a letter or makes a new link, wherever an answer has got to', () => {
    const answer =
      'A **bold *move*** and `code`, [[docs|The Docs]].\n\n1. One\n2. Two **three**\n\n```\n[x](/notes/y) **\n```\n\n' +
      '<b onclick="x">Hi</b> [bad](https://example.com) 2 * 3 * 4';
    const letters = (text: string) => text.replace(/[^a-z0-9]/gi, '');
    const words = (nodes: AnswerNode[]): string =>
      nodes.map((node) => ('value' in node ? node.value : 'children' in node ? words(node.children) : '')).join('');
    for (let end = 1; end <= answer.length; end += 1) {
      const soFar = answer.slice(0, end);
      if (/\[[^\]]*$|\[\[[^\]]*\]$|\]\([^)]*$/.test(soFar)) continue; // the server never sends half a link
      const nodes = parseAnswer(soFar, true);
      expect(linksIn(soFar).every((href) => ['/notes/docs'].includes(href)), soFar).toBe(true);
      const shown = letters(words(nodes));
      expect(letters(soFar.replace('[[docs|', '').replace('(https://example.com)', '').replace(/^\d\. ?/gm, '')).startsWith(shown), soFar).toBe(true);
    }
  });

  it('makes a rule of a line of dashes, not a heading of the words above it', () => {
    expect(read('One\n---\nTwo')).toBe('<paragraph>One</><thematicBreak><paragraph>Two</>');
  });

  it('never shows a mark, or changes what it has shown, wherever an answer has got to', () => {
    const answer = [
      'It is **very *nice*** and _calm_, with `code_in it` and [[docs|The *Docs*]]. Then ~~not~~ 2 * 3.',
      '## A heading with `code`',
      '- One **bold**\n- *Two*\n  1. Nested\n  2. [[docs|Docs]]\n- Three',
      'Straight after:\n1. First\n2) Other',
      '| Name | **What** |\n|---|:--|\n| One | `two` |\n| [[docs|Docs]] | *three* |',
      '```ts\nconst a = `b`; // **c**\n- d\n```',
      '> A quote\n> goes on',
      'Before a rule\n---\n***\n**The end.**',
    ].join('\n\n');
    const full = parseAnswer(answer);
    const whole = readWords(full);
    let before = '';
    for (let end = 1; end <= answer.length; end += 1) {
      const soFar = answer.slice(0, end);
      if (/\[[^\]]*$|\[\[[^\]]*\]$/.test(soFar)) continue; // the server never sends half a link
      const nodes = parseAnswer(soFar, true);
      const words = readWords(nodes);
      expect(whole.startsWith(words), soFar.slice(-40)).toBe(true);
      expect(words.length, soFar.slice(-40)).toBeGreaterThanOrEqual(before.length);
      // The same elements too, apart from the ones that go on.
      const shape = (tree: AnswerNode[]) => show(cutAnswer(tree, before.length));
      if (before) expect(shape(nodes), soFar.slice(-40)).toBe(shape(full));
      before = words;
    }
    expect(before).toBe(whole);
  });
});
