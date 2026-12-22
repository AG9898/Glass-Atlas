import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

const dbMock = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  delete: vi.fn(),
}));

vi.mock('./index', () => ({
  db: dbMock,
}));

import {
  buildLexicalSearchTerms,
  consumeChatRateLimit,
  getNoteConnections,
  getOpenNote,
  getRelatedNotes,
  getNoteChunkCount,
  getTotalCitations,
  hasCurrentSemanticIndex,
  listPublishedNoteCatalog,
  listPublishedNoteTexts,
  recordCitations,
  replaceNoteChunks,
  searchChunksBySimilarity,
  searchNotesByLexical,
  searchNotesBySimilarity,
} from './notes';
import { notes } from './schema';

const noteRow = {
  id: 1,
  slug: 'vector-search',
  title: 'Vector Search',
  body: 'First paragraph.',
  takeaway: 'Use pgvector cosine search.',
  category: 'databases',
  tags: ['postgres', 'rag'],
  image: 'https://example.com/cover.png',
  mediaType: 'image-png',
  publishedAt: new Date('2026-04-03T00:00:00Z'),
  series: 'RAG Notes',
  status: 'published',
  embedding: [0.1, 0.2, 0.3],
  semanticIndexStatus: 'current' as const,
  semanticIndexError: null,
  semanticIndexedAt: new Date('2026-04-02T00:30:00Z'),
  semanticIndexSourceUpdatedAt: new Date('2026-04-02T00:00:00Z'),
  createdAt: new Date('2026-04-01T00:00:00Z'),
  updatedAt: new Date('2026-04-02T00:00:00Z'),
};

type SelectLimitChain = {
  from: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
  orderBy: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
};

function createSelectLimitChain(rows: unknown[]): SelectLimitChain {
  const chain = {} as SelectLimitChain;
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.limit = vi.fn(async () => rows);
  return chain;
}

type SelectChunkChain = {
  from: ReturnType<typeof vi.fn>;
  innerJoin: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
  orderBy: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
};

function createSelectChunkChain(rows: unknown[]): SelectChunkChain {
  const chain = {} as SelectChunkChain;
  chain.from = vi.fn(() => chain);
  chain.innerJoin = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.limit = vi.fn(async () => rows);
  return chain;
}

function chunkContains(chunk: unknown, text: string): boolean {
  if (typeof chunk === 'string') return chunk.includes(text);

  if (typeof chunk === 'object' && chunk !== null && 'value' in chunk) {
    const value = (chunk as { value: unknown }).value;
    return Array.isArray(value) && value.some((part) => typeof part === 'string' && part.includes(text));
  }

  return false;
}

type SourceLookupChain = {
  from: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
};

function createSourceLookupChain(rows: unknown[]): SourceLookupChain {
  const chain = {} as SourceLookupChain;
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(async () => rows);
  return chain;
}

/**
 * Recursively searches a Drizzle SQL/condition object (queryChunks, Param
 * values, column metadata, etc.) for a string value, skipping the `table`
 * key to avoid circular column->table references.
 */
function deepContainsValue(node: unknown, text: string, seen = new WeakSet<object>()): boolean {
  if (typeof node === 'string') return node.includes(text);
  if (Array.isArray(node)) return node.some((item) => deepContainsValue(item, text, seen));

  if (typeof node === 'object' && node !== null) {
    if (seen.has(node)) return false;
    seen.add(node);
    for (const [key, value] of Object.entries(node)) {
      if (key === 'table') continue;
      if (deepContainsValue(value, text, seen)) return true;
    }
  }

  return false;
}

describe('notes DB query helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('extracts bounded lexical terms from short fragments and full questions', () => {
    expect(buildLexicalSearchTerms('RAG')).toEqual(['rag']);
    expect(buildLexicalSearchTerms('How does RAG handle embeddings, security, and docs?')).toEqual([
      'rag',
      'embeddings',
      'security',
      'docs',
    ]);
    expect(buildLexicalSearchTerms('RAG, rag; RAG!')).toEqual(['rag']);
  });

  it('ignores stop words, short tokens, and punctuation for lexical terms', () => {
    expect(buildLexicalSearchTerms('How does this site work?')).toEqual([]);
    expect(buildLexicalSearchTerms('the, and, or, to, of?!')).toEqual([]);
  });

  it('classifies only complete non-stale semantic indexes as current', () => {
    expect(hasCurrentSemanticIndex(noteRow)).toBe(true);
    expect(hasCurrentSemanticIndex({ ...noteRow, semanticIndexStatus: 'pending' })).toBe(false);
    expect(hasCurrentSemanticIndex({ ...noteRow, embedding: null })).toBe(false);
    expect(hasCurrentSemanticIndex({ ...noteRow, semanticIndexedAt: null })).toBe(false);
    expect(hasCurrentSemanticIndex({ ...noteRow, semanticIndexSourceUpdatedAt: null })).toBe(false);
    expect(
      hasCurrentSemanticIndex({
        ...noteRow,
        semanticIndexSourceUpdatedAt: new Date('2026-04-01T23:59:59Z'),
      }),
    ).toBe(false);
  });

  it('getNoteConnections reads published notes only and drops links to anything else', async () => {
    const chain = createSelectLimitChain([]);
    chain.orderBy.mockResolvedValue([
      { slug: 'a', title: 'Note A', body: 'See [[b]], [[a-draft|my draft]] and [[missing]].' },
      { slug: 'b', title: 'Note B', body: 'No links.' },
    ]);
    dbMock.select.mockReturnValue(chain);

    expect(await getNoteConnections()).toEqual([
      expect.objectContaining({ sourceSlug: 'a', targetSlug: 'b', words: 'Note B' }),
    ]);
    const [condition] = chain.where.mock.calls[0] ?? [];
    expect(deepContainsValue(condition, 'status')).toBe(true);
    expect(deepContainsValue(condition, 'published')).toBe(true);
    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(dbMock.delete).not.toHaveBeenCalled();
  });

  it('listPublishedNoteTexts reads published notes only and keeps a missing date missing', async () => {
    const chain = createSelectLimitChain([]);
    chain.orderBy.mockResolvedValue([{ slug: 'a', publishedAt: null }]);
    dbMock.select.mockReturnValue(chain);

    expect(await listPublishedNoteTexts()).toEqual([{ slug: 'a', publishedAt: null }]);
    const [columns] = dbMock.select.mock.calls[0] ?? [];
    expect(columns.publishedAt).toBe(notes.publishedAt); // not the catalog's fallback to the creation date
    const [condition] = chain.where.mock.calls[0] ?? [];
    expect(deepContainsValue(condition, 'status')).toBe(true);
    expect(deepContainsValue(condition, 'published')).toBe(true);
  });

  it('getNoteConnections adds a note being previewed once, as if it were published', async () => {
    const chain = createSelectLimitChain([]);
    chain.orderBy.mockResolvedValue([
      { slug: 'a', title: 'Note A', body: 'See [[draft|the plan]].' },
      { slug: 'b', title: 'Note B', body: 'See [[a]].' },
    ]);
    dbMock.select.mockReturnValue(chain);

    const links = async (body: string, slug = 'draft') =>
      (await getNoteConnections({ slug, title: 'Draft', body })).map(
        ({ sourceSlug, targetSlug }) => `${sourceSlug} > ${targetSlug}`,
      );
    expect(await links('Uses [[b]].')).toEqual(['draft > b', 'a > draft', 'b > a']);
    expect(await links('Now links [[b]].', 'a')).toEqual(['a > b', 'b > a']);
  });

  it('searchNotesBySimilarity orders published notes by pgvector cosine distance', async () => {
    const chain = createSelectLimitChain([noteRow]);
    dbMock.select.mockReturnValue(chain);

    const result = await searchNotesBySimilarity([0.1, 0.2, 0.3], 3);

    expect(result).toEqual([
      expect.objectContaining({
        slug: 'vector-search',
        title: 'Vector Search',
      }),
    ]);
    expect(chain.limit).toHaveBeenCalledWith(3);

    const [orderExpression] = chain.orderBy.mock.calls[0];
    const queryChunks = (orderExpression as { queryChunks: unknown[] }).queryChunks;
    expect(queryChunks.some((chunk) => chunkContains(chunk, '<=>'))).toBe(true);
    expect(queryChunks).toContain('[0.1,0.2,0.3]');
    expect(queryChunks.some((chunk) => chunkContains(chunk, '::vector'))).toBe(true);

    const [whereExpression] = chain.where.mock.calls[0];
    expect(deepContainsValue(whereExpression, 'published')).toBe(true);
    expect(deepContainsValue(whereExpression, 'current')).toBe(true);
  });

  it('searchNotesBySimilarity skips the database when limit is zero', async () => {
    await expect(searchNotesBySimilarity([0.1, 0.2, 0.3], 0)).resolves.toEqual([]);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it('recordCitations bulk-inserts one event per slug', async () => {
    const values = vi.fn(async () => undefined);
    dbMock.insert.mockReturnValue({ values });

    await recordCitations(['first-note', 'second-note']);

    expect(values).toHaveBeenCalledWith([
      { noteSlug: 'first-note' },
      { noteSlug: 'second-note' },
    ]);
  });

  it('recordCitations skips empty citation batches', async () => {
    await recordCitations([]);

    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it('getTotalCitations returns the citation_events count', async () => {
    const from = vi.fn(async () => [{ value: 42 }]);
    dbMock.select.mockReturnValue({ from });

    await expect(getTotalCitations()).resolves.toBe(42);
  });

  it('consumeChatRateLimit inserts/updates by session hash and returns quota state', async () => {
    const now = new Date('2026-05-01T00:00:00.000Z');
    const returning = vi.fn(async () => [{ messageCount: 1, windowStart: now }]);
    const onConflictDoUpdate = vi.fn(() => ({ returning }));
    const values = vi.fn(() => ({ onConflictDoUpdate }));
    dbMock.insert.mockReturnValue({ values });

    const result = await consumeChatRateLimit({
      sessionHash: 'sha256-session-hash',
      maxMessages: 10,
      windowMs: 60 * 60 * 1000,
      now,
    });

    expect(values).toHaveBeenCalledWith({
      sessionHash: 'sha256-session-hash',
      messageCount: 1,
      windowStart: now,
    });
    expect(onConflictDoUpdate).toHaveBeenCalledOnce();
    expect(returning).toHaveBeenCalledOnce();
    expect(result).toEqual({
      allowed: true,
      messageCount: 1,
      remaining: 9,
      limit: 10,
      windowStart: now,
      resetAt: new Date('2026-05-01T01:00:00.000Z'),
    });
  });

  it('consumeChatRateLimit blocks when incremented count exceeds limit', async () => {
    const now = new Date('2026-05-01T00:00:00.000Z');
    const returning = vi.fn(async () => [{ messageCount: 11, windowStart: now }]);
    const onConflictDoUpdate = vi.fn(() => ({ returning }));
    const values = vi.fn(() => ({ onConflictDoUpdate }));
    dbMock.insert.mockReturnValue({ values });

    const result = await consumeChatRateLimit({
      sessionHash: 'sha256-session-hash',
      maxMessages: 10,
      windowMs: 60 * 60 * 1000,
      now,
    });

    expect(result.allowed).toBe(false);
    expect(result.messageCount).toBe(11);
    expect(result.remaining).toBe(0);
  });

  it('consumeChatRateLimit returns a reset window when quota rolls over', async () => {
    const now = new Date('2026-05-01T02:00:00.000Z');
    const resetWindowStart = new Date('2026-05-01T02:00:00.000Z');
    const returning = vi.fn(async () => [{ messageCount: 1, windowStart: resetWindowStart }]);
    const onConflictDoUpdate = vi.fn(() => ({ returning }));
    const values = vi.fn(() => ({ onConflictDoUpdate }));
    dbMock.insert.mockReturnValue({ values });

    const result = await consumeChatRateLimit({
      sessionHash: 'sha256-session-hash',
      maxMessages: 10,
      windowMs: 60 * 60 * 1000,
      now,
    });

    expect(result.allowed).toBe(true);
    expect(result.messageCount).toBe(1);
    expect(result.remaining).toBe(9);
    expect(result.windowStart).toEqual(resetWindowStart);
    expect(result.resetAt).toEqual(new Date('2026-05-01T03:00:00.000Z'));
  });

  it('consumeChatRateLimit validates maxMessages and windowMs', async () => {
    await expect(
      consumeChatRateLimit({
        sessionHash: 'sha256-session-hash',
        maxMessages: 0,
        windowMs: 60 * 60 * 1000,
      }),
    ).rejects.toThrow('maxMessages must be greater than 0');

    await expect(
      consumeChatRateLimit({
        sessionHash: 'sha256-session-hash',
        maxMessages: 10,
        windowMs: 0,
      }),
    ).rejects.toThrow('windowMs must be greater than 0');
  });

  it('replaceNoteChunks upserts current chunks and deletes stale chunk indexes', async () => {
    const onConflictDoUpdate = vi.fn(async () => undefined);
    const values = vi.fn(() => ({ onConflictDoUpdate }));
    const where = vi.fn(async () => undefined);

    dbMock.insert.mockReturnValue({ values });
    dbMock.delete.mockReturnValue({ where });

    await replaceNoteChunks('vector-search', [
      {
        sectionHeading: 'Intro',
        sectionIndex: 0,
        chunkIndex: 0,
        chunkText: 'First chunk',
        embedding: [0.1, 0.2, 0.3],
      },
      {
        sectionHeading: 'Deep Dive',
        sectionIndex: 1,
        chunkIndex: 1,
        chunkText: 'Second chunk',
        embedding: [0.3, 0.2, 0.1],
      },
    ]);

    expect(values).toHaveBeenCalledWith([
      expect.objectContaining({ noteSlug: 'vector-search', chunkIndex: 0 }),
      expect.objectContaining({ noteSlug: 'vector-search', chunkIndex: 1 }),
    ]);
    expect(onConflictDoUpdate).toHaveBeenCalledOnce();
    expect(dbMock.delete).toHaveBeenCalledOnce();
    expect(where).toHaveBeenCalledOnce();
  });

  it('replaceNoteChunks deletes all rows when chunk list is empty', async () => {
    const where = vi.fn(async () => undefined);
    dbMock.delete.mockReturnValue({ where });

    await replaceNoteChunks('vector-search', []);

    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(dbMock.delete).toHaveBeenCalledOnce();
    expect(where).toHaveBeenCalledOnce();
  });

  it('getNoteChunkCount returns the note chunk count', async () => {
    const chain = createSourceLookupChain([{ value: 3 }]);
    dbMock.select.mockReturnValue(chain);

    await expect(getNoteChunkCount('vector-search')).resolves.toBe(3);
    expect(chain.where).toHaveBeenCalledOnce();
  });

  it('searchChunksBySimilarity returns published chunks ordered by cosine distance', async () => {
    const chain = createSelectChunkChain([
      {
        id: 7,
        noteSlug: 'vector-search',
        noteTitle: 'Vector Search',
        sectionHeading: 'Intro',
        sectionIndex: 0,
        chunkIndex: 0,
        chunkText: 'First chunk',
        distance: '0.019',
      },
    ]);
    dbMock.select.mockReturnValue(chain);

    const result = await searchChunksBySimilarity([0.1, 0.2, 0.3], 4);

    expect(result).toEqual([
      expect.objectContaining({
        noteSlug: 'vector-search',
        noteTitle: 'Vector Search',
        distance: 0.019,
      }),
    ]);
    expect(chain.limit).toHaveBeenCalledWith(4);

    const [orderExpression] = chain.orderBy.mock.calls[0];
    const queryChunks = (orderExpression as { queryChunks: unknown[] }).queryChunks;
    expect(queryChunks.some((chunk) => chunkContains(chunk, '<=>'))).toBe(true);
    expect(queryChunks).toContain('[0.1,0.2,0.3]');
    expect(queryChunks.some((chunk) => chunkContains(chunk, '::vector'))).toBe(true);

    const [whereExpression] = chain.where.mock.calls[0];
    expect(deepContainsValue(whereExpression, 'published')).toBe(true);
    expect(deepContainsValue(whereExpression, 'current')).toBe(true);
  });

  it('searchChunksBySimilarity can stay inside one note, and still only a published one', async () => {
    const chain = createSelectChunkChain([]);
    dbMock.select.mockReturnValue(chain);

    await searchChunksBySimilarity([0.1, 0.2, 0.3], 2, 'only-this-note');
    await searchChunksBySimilarity([0.1, 0.2, 0.3], 2);

    const [[inOneNote], [everywhere]] = chain.where.mock.calls;
    expect(deepContainsValue(inOneNote, 'only-this-note')).toBe(true);
    expect(deepContainsValue(inOneNote, 'published')).toBe(true);
    expect(deepContainsValue(inOneNote, 'current')).toBe(true);
    expect(deepContainsValue(everywhere, 'only-this-note')).toBe(false);
  });

  it('listPublishedNoteCatalog reads published notes only, and never a body or an embedding', async () => {
    const { slug, title, takeaway, category, tags, publishedAt } = noteRow;
    const row = { slug, title, takeaway, category, tags, publishedAt };
    const orderBy = vi.fn().mockResolvedValue([row]);
    const where = vi.fn().mockReturnValue({ orderBy });
    dbMock.select.mockReturnValue({ from: vi.fn().mockReturnValue({ where }) });

    await expect(listPublishedNoteCatalog()).resolves.toEqual([row]);
    const query = new PgDialect().sqlToQuery(where.mock.calls[0][0] as SQL);
    expect([query.sql, query.params]).toEqual(['"glass_atlas"."notes"."status" = $1', ['published']]);
    expect(Object.keys(dbMock.select.mock.calls[0][0])).toEqual(Object.keys(row));
  });

  it('getOpenNote asks for a published note only, so a draft looks like no note at all', async () => {
    const chain = createSourceLookupChain([]);
    dbMock.select.mockReturnValue(chain);

    await expect(getOpenNote('a-draft')).resolves.toBeNull();
    const query = new PgDialect().sqlToQuery(chain.where.mock.calls[0][0] as SQL);
    expect(query.sql).toBe(
      '("glass_atlas"."notes"."slug" = $1 and "glass_atlas"."notes"."status" = $2)',
    );
    expect(query.params).toEqual(['a-draft', 'published']);
  });

  it('getOpenNote gives no embedding while the semantic index is out of date', async () => {
    dbMock.select
      .mockReturnValueOnce(createSourceLookupChain([noteRow]))
      .mockReturnValueOnce(createSourceLookupChain([{ ...noteRow, updatedAt: new Date() }]));

    const { slug, title, takeaway, embedding } = noteRow;
    await expect(getOpenNote(slug)).resolves.toEqual({ slug, title, takeaway, embedding });
    await expect(getOpenNote(slug)).resolves.toEqual({ slug, title, takeaway, embedding: null });
  });

  it('searchChunksBySimilarity skips the database when limit is zero', async () => {
    await expect(searchChunksBySimilarity([0.1, 0.2, 0.3], 0)).resolves.toEqual([]);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it('searchNotesByLexical filters to published notes with current semantic indexes', async () => {
    const chain = createSelectLimitChain([
      {
        slug: 'vector-search',
        title: 'Vector Search',
        category: 'databases',
        tags: ['postgres'],
        takeaway: 'Use pgvector cosine search.',
      },
    ]);
    dbMock.select.mockReturnValue(chain);

    const result = await searchNotesByLexical('vector', 5);

    expect(result).toEqual([
      expect.objectContaining({
        slug: 'vector-search',
        title: 'Vector Search',
      }),
    ]);
    const [whereExpression] = chain.where.mock.calls[0];
    expect(deepContainsValue(whereExpression, 'published')).toBe(true);
    expect(deepContainsValue(whereExpression, 'current')).toBe(true);
  });

  it('searchNotesByLexical matches meaningful terms from full natural-language questions', async () => {
    const chain = createSelectLimitChain([]);
    dbMock.select.mockReturnValue(chain);

    await searchNotesByLexical(
      'How does RAG handle self-hosted agent security and documentation prompts?',
      5,
    );

    const [whereExpression] = chain.where.mock.calls[0];
    expect(deepContainsValue(whereExpression, '%rag%')).toBe(true);
    expect(deepContainsValue(whereExpression, '%self%')).toBe(true);
    expect(deepContainsValue(whereExpression, '%hosted%')).toBe(true);
    expect(deepContainsValue(whereExpression, '%agent%')).toBe(true);
    expect(deepContainsValue(whereExpression, '%security%')).toBe(true);
    expect(deepContainsValue(whereExpression, '%documentation%')).toBe(true);
    expect(deepContainsValue(whereExpression, '%prompts%')).toBe(true);
    expect(deepContainsValue(whereExpression, '%how%')).toBe(false);
    expect(deepContainsValue(whereExpression, '%does%')).toBe(false);
  });

  it('searchNotesByLexical skips the database when no meaningful terms remain', async () => {
    await expect(searchNotesByLexical('the, and, or, to, of?!', 5)).resolves.toEqual([]);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it('getRelatedNotes orders published notes by cosine distance to the source embedding, excluding the source note', async () => {
    const sourceChain = createSourceLookupChain([
      {
        embedding: [0.1, 0.2, 0.3],
        semanticIndexStatus: 'current',
        semanticIndexedAt: new Date('2026-04-02T00:30:00Z'),
        semanticIndexSourceUpdatedAt: new Date('2026-04-02T00:00:00Z'),
        updatedAt: new Date('2026-04-02T00:00:00Z'),
      },
    ]);
    const relatedRow = {
      slug: 'other-note',
      title: 'Other Note',
      takeaway: 'Some takeaway.',
      category: 'databases',
      image: null,
      publishedAt: new Date('2026-04-04T00:00:00Z'),
      distance: '0.042',
    };
    const relatedChain = createSelectLimitChain([relatedRow]);
    dbMock.select.mockReturnValueOnce(sourceChain).mockReturnValueOnce(relatedChain);

    const result = await getRelatedNotes('vector-search', 3);

    expect(result).toEqual([{ ...relatedRow, distance: 0.042 }]);
    expect(relatedChain.limit).toHaveBeenCalledWith(3);

    const [orderExpression] = relatedChain.orderBy.mock.calls[0];
    const orderQueryChunks = (orderExpression as { queryChunks: unknown[] }).queryChunks;
    expect(orderQueryChunks.some((chunk) => chunkContains(chunk, '<=>'))).toBe(true);
    expect(orderQueryChunks).toContain('[0.1,0.2,0.3]');
    expect(orderQueryChunks.some((chunk) => chunkContains(chunk, '::vector'))).toBe(true);

    const [whereExpression] = relatedChain.where.mock.calls[0];
    expect(deepContainsValue(whereExpression, 'published')).toBe(true);
    expect(deepContainsValue(whereExpression, 'vector-search')).toBe(true);
  });

  it('getRelatedNotes returns an empty list when the source note has no embedding yet', async () => {
    const sourceChain = createSourceLookupChain([{ embedding: null }]);
    dbMock.select.mockReturnValueOnce(sourceChain);

    await expect(getRelatedNotes('pending-note', 3)).resolves.toEqual([]);
    expect(dbMock.select).toHaveBeenCalledOnce();
  });

  it('getRelatedNotes returns an empty list when the source note does not exist', async () => {
    const sourceChain = createSourceLookupChain([]);
    dbMock.select.mockReturnValueOnce(sourceChain);

    await expect(getRelatedNotes('missing-note', 3)).resolves.toEqual([]);
    expect(dbMock.select).toHaveBeenCalledOnce();
  });

  it('getRelatedNotes skips the database entirely when limit is zero', async () => {
    await expect(getRelatedNotes('vector-search', 0)).resolves.toEqual([]);
    expect(dbMock.select).not.toHaveBeenCalled();
  });
});
