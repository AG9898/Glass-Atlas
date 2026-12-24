import { describe, expect, it } from 'vitest';
import { cutAnswer, readPlain, readWords, type AnswerNode } from './answer-words';
import { parseAnswer } from './chat-markdown';

const ANSWER = 'One **two** three.\n\n- `four`\n- five\n\n| a | b |\n|---|---|\n| | d e |\n\n---\n\nThe end.';

describe('readWords', () => {
  it('has a line for each stretch of words, and no marks', () => {
    expect(readWords(parseAnswer(ANSWER))).toBe('One two three.\nfour\nfive\na\nb\n\nd e\n\nThe end.');
    expect(readWords([])).toBe('');
  });
});

describe('cutAnswer', () => {
  const nodes = parseAnswer(ANSWER);
  const words = readWords(nodes);

  it('shows exactly the first words, and nothing that is still empty but the cells of a row', () => {
    for (let length = 0; length <= words.length; length += 1) {
      const cut = cutAnswer(nodes, length);
      expect(readWords(cut).replace(/\s/g, ''), String(length)).toBe(words.slice(0, length).replace(/\s/g, ''));
      const isEmpty = (node: AnswerNode): boolean =>
        node.type !== 'tableCell' && 'children' in node && (node.children.length === 0 || node.children.some(isEmpty));
      expect(cut.some(isEmpty), String(length)).toBe(false);
    }
    expect(cutAnswer(nodes, 0)).toEqual([]);
  });

  it('gives a row all its cells at once, so that no column moves', () => {
    const table = cutAnswer(nodes, words.indexOf('a') + 1)[2];
    expect(table).toMatchObject({ type: 'table', children: [{ children: [{ type: 'tableCell' }, { children: [] }] }] });
  });

  it('leaves whole parts the same objects, so they are not drawn again', () => {
    const cut = cutAnswer(nodes, words.indexOf('five') + 2);
    expect(cut[0]).toBe(nodes[0]);
    expect(cut[1]).not.toBe(nodes[1]);
    expect(cutAnswer(nodes)).toBe(nodes);
  });
});

describe('readPlain', () => {
  it('shows words without the commonest marks', () => {
    expect(readWords(readPlain('## So\n\n**See** [[docs|the `docs`]] and [this](/how-it-works).\n\n'))).toBe(
      'So\nSee the docs and this.',
    );
  });
});
