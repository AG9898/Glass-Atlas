import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import NoteHero from './NoteHero.svelte';

const hanging = (words: string) => {
  const note = { title: 'Docs', takeaway: null, category: null, publishedAt: null, minutes: 1 };
  const linked = [{ slug: 'loop', title: 'The Loop', category: 'tooling', words }];
  const { body } = render(NoteHero, { props: { note, linked, tag: 'h1' } });
  return body.replace(/<!--.*?-->/g, '').split('class="hang')[1];
};

it('shows the author’s linking words above a linked note’s title', () => {
  expect(hanging('the skill')).toMatch(/>the skill<\/p> <a [^>]*>The Loop<\/a>/);
});

it('says the title once when the author wrote no words of their own', () => {
  expect(hanging('The Loop').match(/The Loop/g)).toHaveLength(1);
});
