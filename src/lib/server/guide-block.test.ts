import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));

import { parseBlock, readGuideAnswer } from './guide-block';

const LINE = '{"covered":true,"open":"bfr/scaling","links":[]}';
const FIELDS = { covered: true, open: 'bfr/scaling', links: [] };

/** Reads an answer as it grows by one character, as the visitor's browser would get it. */
function read(written: string) {
  let shown = '';
  for (let length = 1; length <= written.length; length += 1) {
    const { text } = readGuideAnswer(written.slice(0, length));
    expect(text.startsWith(shown), `"${shown}" was taken back`).toBe(true);
    shown = text;
  }
  const { text, block } = readGuideAnswer(written, true);
  expect(text.startsWith(shown)).toBe(true);
  return { text, fields: parseBlock(block) };
}

describe('the line before an answer', () => {
  it.each([
    ['as asked', `<<<${LINE}>>>\nThe answer.`],
    ['on the same line as the answer', `<<<${LINE}>>> The answer.`],
    ['without its marks', `${LINE}\nThe answer.`],
    ['in a code fence', `\`\`\`json\n<<<${LINE}>>>\n\`\`\`\n\nThe answer.`],
    ['in a fence, without its marks', `\`\`\`\n${LINE}\n\`\`\`\nThe answer.`],
    ['with a fence inside its marks', `<<<\n\`\`\`json\n${LINE}\n\`\`\`\n>>>\nThe answer.`],
    ['over several lines', `<<<${JSON.stringify(FIELDS, null, 2)}>>>\n\nThe answer.`],
    ['without its last bracket', `<<<${LINE.slice(0, -1)}>>>\nThe answer.`],
    ['without its last bracket and marks', `<<<${LINE.slice(0, -1)}\nThe answer.`],
    ['without its last two brackets', `<<<${LINE.slice(0, -2)}>>>\nThe answer.`],
  ])('is read %s', (_, written) => {
    expect(read(written)).toEqual({ text: 'The answer.', fields: FIELDS });
  });

  it.each([
    ['not JSON', '<<<open: bfr/scaling>>>\nThe answer.'],
    ['words without quotes', '<<<{\n  covered: true,\n  open: bfr/scaling\n}>>>\nThe answer.'],
    ['two in one', `<<<{"open":{"a":"b"},}>>>\nThe answer.`],
    ['an empty fence', '```\nThe answer.'],
    ['nothing', 'The answer.'],
  ])('is hidden when it holds %s', (_, written) => {
    expect(read(written)).toEqual({ text: 'The answer.', fields: null });
  });

  it('is hidden without effect after or inside the text', () => {
    expect(read(`The answer.\n\n<<<${LINE}>>>`)).toEqual({ text: 'The answer.', fields: null });
    expect(read(`The answer.\n\`\`\`json\n${LINE}\n\`\`\``)).toEqual({ text: 'The answer.', fields: null });
    expect(read(`One. <<<${LINE}>>>Two.`)).toEqual({ text: 'One. Two.', fields: null });
    expect(read(`<<<${LINE}>>>\n<<<{"open":"cv"}>>>\nThe answer.`)).toEqual({ text: 'The answer.', fields: FIELDS });
  });

  it('never shows any of it when it breaks off, wherever that is', () => {
    const written = `<<<${LINE}>>>`;
    for (let length = 1; length <= written.length; length += 1) {
      const before = read(written.slice(0, length)).text;
      expect(before.replace(/</g, ''), written.slice(0, length)).toBe('');
      expect(read(`The answer. ${written.slice(0, length)}`).text.replace(/[ <]+$/, '')).toBe('The answer.');
    }
  });

  it('leaves ordinary text alone', () => {
    const text = 'It took 3 < 4 days, **88%** fewer `calls`.\n\n- One\n- Two > one';
    expect(read(text)).toEqual({ text, fields: null });
  });
});
