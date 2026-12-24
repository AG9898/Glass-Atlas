/**
 * The admin list: what it sends to the browser, and that deleting asks first. The question itself is
 * checked in a browser (docs/TESTING.md).
 */
import type { ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { deleteNote, listNotes } from '$lib/server/db/notes';
import { actions, load } from '../routes/admin/+page.server';
import Page from '../routes/admin/+page.svelte';

vi.mock('$lib/server/db/notes', () => ({ deleteNote: vi.fn(), listNotes: vi.fn() }));

const NOTE = {
  slug: 'docs',
  title: 'Docs',
  body: 'secret body',
  embedding: [0.1],
  status: 'draft',
  publishedAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  semanticIndexStatus: 'pending',
  semanticIndexError: null,
  semanticIndexSourceUpdatedAt: null,
};

const loadList = async () => {
  vi.mocked(listNotes).mockResolvedValue([NOTE] as never);
  return (await load({} as Parameters<typeof load>[0])) as ComponentProps<typeof Page>['data'];
};
const remove = (fields: Record<string, string>) => {
  const body = new URLSearchParams(fields);
  return actions.delete({ request: new Request('https://glassatlas.dev/admin', { method: 'POST', body }) } as never);
};

describe('admin list', () => {
  it('keeps note bodies and embeddings on the server', async () => {
    expect(JSON.stringify(await loadList())).not.toMatch(/secret body|embedding/);
  });

  it('has a Delete button that sends nothing by itself', async () => {
    const { body } = render(Page, { props: { data: await loadList(), form: null } });
    expect(body).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*>(<!---->)?Delete</);
    expect(body).not.toContain('?/delete');
    expect(body).not.toContain('type="submit"');
  });

  it('deletes the note it was asked to, and nothing without one', async () => {
    await remove({ slug: 'docs' });
    expect(vi.mocked(deleteNote).mock.calls).toEqual([['docs']]);
    expect(await remove({ slug: ' ' })).toMatchObject({ status: 400 });
    expect(deleteNote).toHaveBeenCalledTimes(1);
  });
});
