import { beforeEach, describe, expect, it, vi } from 'vitest';

// Only the embedding request is mocked; cutting a body into chunks is real.
vi.mock('./embeddings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./embeddings')>()),
  embedText: vi.fn(),
}));

// Mock DB notes module
vi.mock('./db/notes', () => ({
  searchChunksBySimilarity: vi.fn(),
  searchNotesByLexical: vi.fn(),
}));

import { chunkBodyBySectionAndParagraph, embedText } from './embeddings';
import { searchChunksBySimilarity, searchNotesByLexical } from './db/notes';
import {
  assembleContext,
  hasSufficientCoverage,
  buildChatSources,
  buildSemanticSearchQuery,
  detectCatalogIntent,
  buildCatalogContext,
  buildCatalogFallbackResponse,
  SEMANTIC_CONFIDENCE_THRESHOLDS,
} from './chat';

const mockEmbedText = vi.mocked(embedText);
const mockSearchChunks = vi.mocked(searchChunksBySimilarity);
const mockSearchLexical = vi.mocked(searchNotesByLexical);

const chunkA1 = {
  id: 1,
  noteSlug: 'vector-search',
  noteTitle: 'Vector Search',
  sectionHeading: 'Overview',
  sectionIndex: 0,
  chunkIndex: 0,
  chunkText: 'Use pgvector cosine search for RAG retrieval.',
  distance: 0.05,
};

const chunkA2 = {
  id: 2,
  noteSlug: 'vector-search',
  noteTitle: 'Vector Search',
  sectionHeading: 'Implementation',
  sectionIndex: 1,
  chunkIndex: 1,
  chunkText: 'Index your embeddings with an HNSW index for fast ANN queries.',
  distance: 0.12,
};

const chunkB1 = {
  id: 3,
  noteSlug: 'rag-pipeline',
  noteTitle: 'RAG Pipeline',
  sectionHeading: null,
  sectionIndex: 0,
  chunkIndex: 0,
  chunkText: 'Retrieval-augmented generation combines search with LLMs.',
  distance: 0.18,
};

const lexicalNoteC = {
  slug: 'llm-basics',
  title: 'LLM Basics',
  category: 'ai',
  tags: ['llm', 'gpt'],
  takeaway: 'Language models predict the next token.',
};

const lexicalNoteD = {
  slug: 'embeddings-intro',
  title: 'Embeddings Intro',
  category: 'ml',
  tags: ['embeddings'],
  takeaway: 'Embeddings map text to dense vectors.',
};

describe('assembleContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEmbedText.mockResolvedValue([0.1, 0.2, 0.3]);
    // By default, lexical returns nothing (semantic-only path)
    mockSearchLexical.mockResolvedValue([]);
  });

  // ----- semantic-only behaviour (existing coverage) -----

  it('returns context string and cited slugs from retrieved chunks', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1, chunkB1]);

    const result = await assembleContext('how does vector search work?');

    expect(result.citedSlugs).toEqual(['vector-search', 'rag-pipeline']);
    expect(result.context).toContain('vector-search');
    expect(result.context).toContain('rag-pipeline');
    expect(result.confidence).toMatchObject({
      tier: 'high',
      bestSemanticDistance: 0.05,
      lexicalMatchCount: 0,
    });
  });

  it('embeds the query before searching chunks and calls lexical search in parallel', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1]);

    await assembleContext('query text');

    expect(mockEmbedText).toHaveBeenCalledWith('query text');
    expect(mockSearchChunks).toHaveBeenCalledWith([0.1, 0.2, 0.3], 20);
    // Lexical query called with the original string
    expect(mockSearchLexical).toHaveBeenCalledWith('query text', 10);
  });

  it('expands local aliases for semantic search while preserving lexical query text', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1]);

    await assembleContext("How does the creator employ LLM's?");

    expect(mockEmbedText).toHaveBeenCalledWith(
      "How does the creator author Aden Glass Atlas use employ LLMs large language models AI chatbot?",
    );
    expect(mockSearchLexical).toHaveBeenCalledWith("How does the creator employ LLM's?", 10);
  });

  it('includes chunk text in context', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1]);

    const result = await assembleContext('test');

    expect(result.context).toContain('Use pgvector cosine search for RAG retrieval.');
  });

  it('includes section heading when present', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1]);

    const result = await assembleContext('test');

    expect(result.context).toContain('Section: Overview');
  });

  it('omits section heading line when sectionHeading is null', async () => {
    mockSearchChunks.mockResolvedValue([chunkB1]);

    const result = await assembleContext('test');

    expect(result.context).not.toContain('Section:');
    expect(result.context).toContain('Retrieval-augmented generation combines search with LLMs.');
  });

  it('groups multiple chunks from the same note under one context block', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1, chunkA2]);

    const result = await assembleContext('vector indexing');

    // Only one slug for the note, but both excerpts should appear
    expect(result.citedSlugs).toEqual(['vector-search']);
    expect(result.context).toContain('Use pgvector cosine search for RAG retrieval.');
    expect(result.context).toContain('Index your embeddings with an HNSW index for fast ANN queries.');
  });

  it('caps chunks per note at MAX_CHUNKS_PER_NOTE (2)', async () => {
    const chunkA3 = {
      id: 4,
      noteSlug: 'vector-search',
      noteTitle: 'Vector Search',
      sectionHeading: 'Advanced',
      sectionIndex: 2,
      chunkIndex: 2,
      chunkText: 'Third chunk that should be excluded.',
      distance: 0.25,
    };
    mockSearchChunks.mockResolvedValue([chunkA1, chunkA2, chunkA3]);

    const result = await assembleContext('test');

    // Third chunk text must not appear
    expect(result.context).not.toContain('Third chunk that should be excluded.');
    // But the first two should
    expect(result.context).toContain('Use pgvector cosine search for RAG retrieval.');
    expect(result.context).toContain('Index your embeddings with an HNSW index for fast ANN queries.');
  });

  it('limits distinct notes to MAX_NOTES_IN_CONTEXT (5)', async () => {
    const manyChunks = Array.from({ length: 10 }, (_, i) => ({
      id: i + 10,
      noteSlug: `note-${i}`,
      noteTitle: `Note ${i}`,
      sectionHeading: null,
      sectionIndex: 0,
      chunkIndex: 0,
      chunkText: `Content of note ${i}.`,
      distance: 0.1 * (i + 1),
    }));
    mockSearchChunks.mockResolvedValue(manyChunks);

    const result = await assembleContext('broad query');

    // Should cite exactly 5 notes, not 10
    expect(result.citedSlugs).toHaveLength(5);
  });

  it('returns empty context and no slugs when no chunks and no lexical matches', async () => {
    mockSearchChunks.mockResolvedValue([]);
    mockSearchLexical.mockResolvedValue([]);

    const result = await assembleContext('unknown topic');

    expect(result.context).toBe('');
    expect(result.citedSlugs).toEqual([]);
    expect(result.confidence).toEqual({
      tier: 'low',
      bestSemanticDistance: null,
      lexicalMatchCount: 0,
    });
  });

  it('includes note slug and title in context block', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1]);

    const result = await assembleContext('test');

    expect(result.context).toContain('Slug: vector-search');
    expect(result.context).toContain('Title: Vector Search');
  });

  it('preserves order of notes by chunk similarity rank', async () => {
    // chunkA1 has distance 0.05, chunkB1 has 0.18 — A should be cited first
    mockSearchChunks.mockResolvedValue([chunkA1, chunkB1]);

    const result = await assembleContext('test');

    expect(result.citedSlugs[0]).toBe('vector-search');
    expect(result.citedSlugs[1]).toBe('rag-pipeline');
  });

  // ----- lexical retrieval behaviour -----

  it('appends lexical-only notes not already in semantic set', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1]);
    mockSearchLexical.mockResolvedValue([lexicalNoteC]);

    const result = await assembleContext('vector llm query');

    expect(result.citedSlugs).toContain('vector-search');
    expect(result.citedSlugs).toContain('llm-basics');
  });

  it('does not duplicate a note already present in the semantic set', async () => {
    // semantic returns vector-search; lexical also returns vector-search
    const lexicalOverlap = {
      slug: 'vector-search',
      title: 'Vector Search',
      category: 'databases',
      tags: ['rag'],
      takeaway: 'Semantic search with pgvector.',
    };
    mockSearchChunks.mockResolvedValue([chunkA1]);
    mockSearchLexical.mockResolvedValue([lexicalOverlap, lexicalNoteC]);

    const result = await assembleContext('vector');

    // vector-search should appear exactly once
    expect(result.citedSlugs.filter((s) => s === 'vector-search')).toHaveLength(1);
    expect(result.citedSlugs).toContain('llm-basics');
  });

  it('lexical-only note includes slug, title, and takeaway', async () => {
    mockSearchChunks.mockResolvedValue([]);
    mockSearchLexical.mockResolvedValue([lexicalNoteC]);

    const result = await assembleContext('language models');

    expect(result.context).toContain('Slug: llm-basics');
    expect(result.context).toContain('Title: LLM Basics');
    expect(result.context).toContain(
      'Takeaway to synthesize (rewrite in your own words, do not copy wording): Language models predict the next token.',
    );
  });

  it('lexical-only note without takeaway omits the takeaway line', async () => {
    const noTakeaway = { ...lexicalNoteC, takeaway: null };
    mockSearchChunks.mockResolvedValue([]);
    mockSearchLexical.mockResolvedValue([noTakeaway]);

    const result = await assembleContext('language models');

    expect(result.context).not.toContain('Takeaway to synthesize');
    expect(result.context).toContain('Slug: llm-basics');
  });

  it('returns non-empty context when only lexical matches exist (no semantic chunks)', async () => {
    mockSearchChunks.mockResolvedValue([]);
    mockSearchLexical.mockResolvedValue([lexicalNoteC]);

    const result = await assembleContext('language model basics');

    expect(result.context).not.toBe('');
    expect(result.citedSlugs).toEqual(['llm-basics']);
    expect(result.confidence).toEqual({
      tier: 'borderline',
      bestSemanticDistance: null,
      lexicalMatchCount: 1,
    });
  });

  it('semantic notes appear before lexical-only notes in the context', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1]);
    mockSearchLexical.mockResolvedValue([lexicalNoteC]);

    const result = await assembleContext('vector llm');

    const semanticIdx = result.citedSlugs.indexOf('vector-search');
    const lexicalIdx = result.citedSlugs.indexOf('llm-basics');
    expect(semanticIdx).toBeLessThan(lexicalIdx);
  });

  it('fused candidate list is capped at MAX_NOTES_IN_CONTEXT (5) across both sources', async () => {
    // 4 semantic notes
    const semanticChunks = Array.from({ length: 4 }, (_, i) => ({
      id: i,
      noteSlug: `semantic-note-${i}`,
      noteTitle: `Semantic Note ${i}`,
      sectionHeading: null,
      sectionIndex: 0,
      chunkIndex: 0,
      chunkText: `Semantic content ${i}.`,
      distance: 0.1 * (i + 1),
    }));
    // 4 lexical notes (different slugs)
    const lexicalNotes = Array.from({ length: 4 }, (_, i) => ({
      slug: `lexical-note-${i}`,
      title: `Lexical Note ${i}`,
      category: 'topic',
      tags: null,
      takeaway: null,
    }));

    mockSearchChunks.mockResolvedValue(semanticChunks);
    mockSearchLexical.mockResolvedValue(lexicalNotes);

    const result = await assembleContext('mixed query');

    expect(result.citedSlugs).toHaveLength(5);
    // First 4 are semantic, 1 lexical fills the slot
    expect(result.citedSlugs.filter((s) => s.startsWith('semantic-'))).toHaveLength(4);
    expect(result.citedSlugs.filter((s) => s.startsWith('lexical-'))).toHaveLength(1);
  });

  it('lexical retrieval appends multiple non-overlapping notes up to remaining slots', async () => {
    // Semantic returns 2 notes
    mockSearchChunks.mockResolvedValue([chunkA1, chunkB1]);
    // Lexical returns 4 non-overlapping notes; only 3 should fill remaining slots
    mockSearchLexical.mockResolvedValue([
      lexicalNoteC,
      lexicalNoteD,
      { slug: 'note-e', title: 'Note E', category: null, tags: null, takeaway: null },
      { slug: 'note-f', title: 'Note F', category: null, tags: null, takeaway: null },
    ]);

    const result = await assembleContext('broad query');

    expect(result.citedSlugs).toHaveLength(5);
    expect(result.citedSlugs).toContain('vector-search');
    expect(result.citedSlugs).toContain('rag-pipeline');
    expect(result.citedSlugs).toContain('llm-basics');
    expect(result.citedSlugs).toContain('embeddings-intro');
    expect(result.citedSlugs).toContain('note-e');
    // note-f is the 6th candidate and must be excluded
    expect(result.citedSlugs).not.toContain('note-f');
  });
});

describe('assembleContext — confidence tiers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEmbedText.mockResolvedValue([0.1, 0.2, 0.3]);
    mockSearchLexical.mockResolvedValue([]);
  });

  it('classifies chunks at or below the high cutoff as high confidence', async () => {
    mockSearchChunks.mockResolvedValue([
      { ...chunkA1, distance: SEMANTIC_CONFIDENCE_THRESHOLDS.highMaxDistance },
    ]);

    const result = await assembleContext('high confidence topic');

    expect(result.confidence.tier).toBe('high');
    expect(result.confidence.bestSemanticDistance).toBe(
      SEMANTIC_CONFIDENCE_THRESHOLDS.highMaxDistance,
    );
  });

  it('classifies chunks between high and low cutoffs as borderline confidence', async () => {
    const borderlineDistance = SEMANTIC_CONFIDENCE_THRESHOLDS.highMaxDistance + 0.01;
    mockSearchChunks.mockResolvedValue([{ ...chunkA1, distance: borderlineDistance }]);

    const result = await assembleContext('adjacent topic');

    expect(result.confidence.tier).toBe('borderline');
    expect(result.confidence.bestSemanticDistance).toBe(borderlineDistance);
  });

  it('classifies clearly distant semantic matches above the low cutoff as low confidence', async () => {
    const lowConfidenceDistance = SEMANTIC_CONFIDENCE_THRESHOLDS.borderlineMaxDistance + 0.01;
    mockSearchChunks.mockResolvedValue([{ ...chunkA1, distance: lowConfidenceDistance }]);
    mockSearchLexical.mockResolvedValue([lexicalNoteC]);

    const result = await assembleContext('irrelevant nearest neighbor');

    expect(result.context).toContain('vector-search');
    expect(result.confidence).toMatchObject({
      tier: 'low',
      bestSemanticDistance: lowConfidenceDistance,
      lexicalMatchCount: 1,
    });
  });

  it('keeps lexical-only retrieval in the borderline tier as supporting evidence', async () => {
    mockSearchChunks.mockResolvedValue([]);
    mockSearchLexical.mockResolvedValue([lexicalNoteC]);

    const result = await assembleContext('llm basics');

    expect(result.confidence).toEqual({
      tier: 'borderline',
      bestSemanticDistance: null,
      lexicalMatchCount: 1,
    });
  });
});

/**
 * Follow-ups. Distances are the ones measured on the published notes
 * (2026-12-22): a question's own, and with the previous question and titles added.
 */
describe('assembleContext in a conversation', () => {
  const DOCS = { slug: 'docs', title: 'Documentation Is Agent Infrastructure' };
  const previous = { question: 'Why does documentation matter?', notes: [DOCS] };
  const openNote = { ...DOCS, takeaway: 'Repo docs are for agents too.', embedding: [9] };

  /** Which notes each search finds, best first. "With previous" is any query of more than one line. */
  function arrange(alone: [string, number][], withPrevious: [string, number][] = [['docs', 0.36]]) {
    const chunks = (found: [string, number][]) =>
      found.map(([slug, distance], i) => ({
        ...chunkA1,
        id: i,
        noteSlug: slug,
        noteTitle: slug === 'docs' ? DOCS.title : `Title of ${slug}`,
        chunkText: `Passage from ${slug}.`,
        distance,
      }));
    mockEmbedText.mockImplementation(async (query) => (query.includes('\n') ? [2] : [1]));
    mockSearchChunks.mockImplementation(async ([kind], _limit, slug) => {
      if (slug) return chunks([[slug, kind === 9 ? 0.35 : 0.6]]);
      return chunks(kind === 2 ? withPrevious : alone);
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchLexical.mockResolvedValue([]);
  });

  it('searches for a question that only points back with the previous question and titles', async () => {
    arrange([['terminal', 0.8]]);

    const result = await assembleContext('what about the second one?', { previous });

    expect(result.citedSlugs).toEqual(['docs']);
    expect(result.confidence.tier).toBe('high');
    expect(mockEmbedText.mock.calls).toEqual([
      ['what about the second one?\nWhy does documentation matter?\nDocumentation Is Agent Infrastructure'],
    ]);
  });

  it('answers a follow-up that matched nothing by itself, but as limited coverage', async () => {
    arrange([['persistent', 0.756]]);

    const result = await assembleContext('Any downsides?', { previous });

    expect(result.citedSlugs).toEqual(['docs']);
    expect(result.confidence.tier).toBe('borderline');
  });

  it('keeps the best note of the question itself beside the notes just discussed', async () => {
    arrange([['loop', 0.651]], [['docs', 0.36], ['integration', 0.4]]);
    const vague = await assembleContext('Does that work for a small team?', { previous });
    expect(vague.citedSlugs).toEqual(['docs', 'loop', 'integration']);
    expect(vague.confidence.tier).toBe('borderline');

    arrange([['context', 0.479]]);
    const compare = await assembleContext('How does that compare with infinite context?', { previous });
    expect(compare.citedSlugs).toEqual(['context', 'docs']);
    expect(compare.confidence.tier).toBe('high');
  });

  it('never lists a note twice or goes over five notes', async () => {
    const five: [string, number][] = [['docs', 0.3], ['a', 0.31], ['b', 0.32], ['c', 0.33], ['loop', 0.34]];
    arrange([['loop', 0.6]], five);

    const { citedSlugs } = await assembleContext('Does that scale?', { previous });

    expect(citedSlugs).toEqual(['docs', 'loop', 'a', 'b', 'c']);
  });

  it.each([
    ['What do you think about infinite context windows?', 'context', 0.481, 'high'],
    ['Do you prefer the terminal or an app?', 'terminal', 0.52, 'borderline'],
    ['Tell me about MCP', 'integration', 0.65, 'borderline'],
    ['Infinite context windows?', 'context', 0.45, 'high'],
  ])('leaves the notes just discussed out of a new topic: %s', async (question, slug, distance, tier) => {
    arrange([[slug, distance]]);

    const result = await assembleContext(question, { previous });

    expect(result.citedSlugs).toEqual([slug]);
    expect(result.confidence.tier).toBe(tier);
  });

  it('reads a question that points nowhere as a follow-up only if the last note is the closest one', async () => {
    const question = 'What tools are needed for the server?';
    arrange([['docs', 0.706]]);
    expect(hasSufficientCoverage(await assembleContext(question, { previous }))).toBe(true);
    arrange([['loop', 0.706]]);
    expect(hasSufficientCoverage(await assembleContext(question, { previous }))).toBe(false);
  });

  it.each([
    ['What is the best pasta recipe for a weeknight dinner?', 0.902],
    ['Pasta recipes?', 0.897],
    ['Is it going to rain tomorrow?', 0.899],
    ['How long does it take to boil an egg?', 0.945],
  ])('still finds nothing for an unrelated question: %s', async (question, distance) => {
    arrange([['docs', distance]]);

    for (const situation of [{ previous }, { openNote }, { previous, openNote }]) {
      expect(hasSufficientCoverage(await assembleContext(question, situation))).toBe(false);
    }
  });

  it('finds nothing for a follow-up to a question that was not covered', async () => {
    arrange([['loop', 0.8]], [['loop', 0.9]]);
    const pasta = { question: 'What is the best pasta recipe?', notes: [] };

    for (const question of ['why?', 'Any downsides?']) {
      const result = await assembleContext(question, { previous: pasta });
      expect(hasSufficientCoverage(result)).toBe(false);
    }
  });

  it('answers "what is this note about?" from the open note alone, with no search', async () => {
    arrange([['inspiration', 0.553]]);

    for (const situation of [{ openNote }, { openNote, previous }]) {
      const result = await assembleContext('What is this note about?', situation);
      expect(hasSufficientCoverage(result)).toBe(true);
      expect(result.confidence.tier).toBe('high');
      expect(result.citedNotes).toEqual([{ ...DOCS, snippet: 'Passage from docs.' }]);
      expect(result.context).toBe(
        'Open note: "Documentation Is Agent Infrastructure" (slug: docs). The visitor is reading it now.\n\n' +
          'Retrieved notes:\n\nSlug: docs\nTitle: Documentation Is Agent Infrastructure\n' +
          'Takeaway to synthesize (rewrite in your own words, do not copy wording): Repo docs are for agents too.\nSection: Overview\n' +
          'Evidence to paraphrase (rewrite in your own words, do not copy wording): Passage from docs.',
      );
    }
    expect(mockEmbedText).not.toHaveBeenCalled();
    expect(mockSearchChunks).toHaveBeenCalledWith([9], 2, 'docs');
  });

  it('uses only the takeaway of an open note whose index is out of date', async () => {
    const result = await assembleContext('What is this note about?', {
      openNote: { ...openNote, embedding: null },
    });

    expect(mockSearchChunks).not.toHaveBeenCalled();
    expect(result.context).toContain('Repo docs are for agents too.');
    expect(hasSufficientCoverage(result)).toBe(true);
  });

  it('adds another note to a "this note" question only for a clear match', async () => {
    arrange([['integration', 0.588]]);
    const security = await assembleContext('What does this note say about security?', { openNote });
    expect(security.citedSlugs).toEqual(['docs']);
    expect(security.confidence.tier).toBe('borderline');

    arrange([['loop', 0.36]]);
    const compare = await assembleContext('How does this note differ from The Loop?', { openNote });
    expect(compare.citedSlugs).toEqual(['docs', 'loop']);
  });

  it('gives the model the open note with any other answer, but cites it only if it was found', async () => {
    arrange([['context', 0.481]]);
    const elsewhere = await assembleContext('What about infinite context windows?', { openNote });
    expect(elsewhere.citedSlugs).toEqual(['context']);
    expect(elsewhere.context).toContain('Open note: "Documentation Is Agent Infrastructure"');
    expect(elsewhere.context).toContain('Passage from docs.');

    arrange([['context', 0.481], ['docs', 0.49]]);
    const both = await assembleContext('What about infinite context windows?', { openNote });
    expect(both.citedSlugs).toEqual(['context', 'docs']);
    expect(both.context.match(/Slug: docs/g)).toHaveLength(1);
  });

  it('takes the open note as the subject when the conversation has not started', async () => {
    arrange([['loop', 0.651]]);

    const result = await assembleContext('Does that work for a small team?', { openNote });

    expect(mockEmbedText).toHaveBeenCalledWith(`Does that work for a small team?\n${DOCS.title}`);
    expect(result.citedSlugs).toEqual(['docs', 'loop']);
  });
});

describe('buildSemanticSearchQuery', () => {
  it('adds site-specific aliases for common creator and AI phrasing', () => {
    const result = buildSemanticSearchQuery("How does Aden use RAG and LLM's on this site?");

    expect(result).toContain('Aden author');
    expect(result).toContain('RAG retrieval augmented generation semantic search embeddings');
    expect(result).toContain('LLMs large language models AI chatbot');
    expect(result).toContain('this site Glass Atlas personal website');
  });

  it('leaves unrelated wording unchanged', () => {
    expect(buildSemanticSearchQuery('what is the capital of France')).toBe(
      'what is the capital of France',
    );
  });
});

describe('hasSufficientCoverage', () => {
  it('returns true when context is non-empty and citedSlugs is non-empty', () => {
    expect(hasSufficientCoverage({
      context: 'Retrieved notes:\n\nSlug: foo',
      citedSlugs: ['foo'],
      citedNotes: [{ slug: 'foo', title: 'Foo', snippet: 'A foo excerpt.' }],
      confidence: { tier: 'high', bestSemanticDistance: 0.1, lexicalMatchCount: 0 },
    })).toBe(true);
  });

  it('returns false when context is empty string', () => {
    expect(hasSufficientCoverage({
      context: '',
      citedSlugs: [],
      citedNotes: [],
      confidence: { tier: 'low', bestSemanticDistance: null, lexicalMatchCount: 0 },
    })).toBe(false);
  });

  it('returns false when context is empty but citedSlugs has entries (degenerate state)', () => {
    // Should never happen in practice, but gate is conservative.
    expect(hasSufficientCoverage({
      context: '',
      citedSlugs: ['foo'],
      citedNotes: [{ slug: 'foo', title: 'Foo', snippet: 'A foo excerpt.' }],
      confidence: { tier: 'high', bestSemanticDistance: 0.1, lexicalMatchCount: 0 },
    })).toBe(false);
  });

  it('returns false when context is non-empty but citedSlugs is empty (degenerate state)', () => {
    expect(hasSufficientCoverage({
      context: 'some context',
      citedSlugs: [],
      citedNotes: [],
      confidence: { tier: 'high', bestSemanticDistance: 0.1, lexicalMatchCount: 0 },
    })).toBe(false);
  });

  it('returns true for minimal valid context with a single slug', () => {
    expect(hasSufficientCoverage({
      context: 'x',
      citedSlugs: ['any-slug'],
      citedNotes: [{ slug: 'any-slug', title: 'Any Slug', snippet: 'An excerpt.' }],
      confidence: { tier: 'borderline', bestSemanticDistance: 0.4, lexicalMatchCount: 0 },
    })).toBe(true);
  });

  it('returns false for low confidence even when snippets and citations exist', () => {
    expect(hasSufficientCoverage({
      context: 'Retrieved notes:\n\nSlug: maybe-related',
      citedSlugs: ['maybe-related'],
      citedNotes: [{ slug: 'maybe-related', title: 'Maybe Related', snippet: 'An excerpt.' }],
      confidence: { tier: 'low', bestSemanticDistance: 0.9, lexicalMatchCount: 0 },
    })).toBe(false);
  });
});

describe('assembleContext — synthesis prompt wording', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEmbedText.mockResolvedValue([0.1, 0.2, 0.3]);
    mockSearchLexical.mockResolvedValue([]);
  });

  it('labels semantic chunks as evidence to paraphrase rather than raw excerpts', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1]);

    const result = await assembleContext('vector search');

    expect(result.context).toContain('Evidence to paraphrase (rewrite in your own words, do not copy wording):');
    expect(result.context).not.toContain('Excerpt:');
  });

  it('labels lexical takeaways as material to synthesize', async () => {
    mockSearchChunks.mockResolvedValue([]);
    mockSearchLexical.mockResolvedValue([lexicalNoteC]);

    const result = await assembleContext('language models');

    expect(result.context).toContain('Takeaway to synthesize (rewrite in your own words, do not copy wording):');
  });
});

describe('assembleContext: what a component can be built from', () => {
  const long = `${'Agents need a place to read. '.repeat(8).trim()} [Docs](https://x.dev) are that place. ${'More follows here. '.repeat(10).trim()}`;
  const body = `${long}\n\n## Steps\n\nThe loop:\n\n1. Plan\n2. ${'Write it down and '.repeat(6)}stop\n\nThen:\n\n3. Rest`;
  const text = (slug: string, body: string, publishedAt: Date | null) => ({
    slug, title: `Title of ${slug}`, body, takeaway: 'T.', category: null, publishedAt,
  });
  const published = [text('docs', body, new Date('2026-06-08T09:00:00.000Z')), text('other', 'Short.', null)];
  const chunk = (slug: string, body: string, index = 0) => ({
    ...chunkBodyBySectionAndParagraph(body)[index],
    id: slug.length * 10 + index, noteSlug: slug, noteTitle: `Title of ${slug}`, distance: 0.2,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockEmbedText.mockResolvedValue([1]);
    mockSearchLexical.mockResolvedValue([]);
  });

  it('writes the ids next to what they stand for, with dates and a shortened quote', async () => {
    mockSearchChunks.mockResolvedValue([chunk('docs', body), chunk('other', 'Short.')]);

    const { context, evidence } = await assembleContext('q', { published });

    const quote = evidence.passages.get('P1')!.quote.text;
    expect(quote.length).toBeLessThan(long.length);
    expect(context).toBe(
      'Retrieved notes:\n\nSlug: docs\nTitle: Title of docs\nPublished: 2026-06-08\nPassage P1\n' +
        `Evidence to paraphrase (rewrite in your own words, do not copy wording): ${long}\n` +
        `Quote shown for P1: "${quote}"\n` +
        'List L1 (section: Steps): The loop: 1. Plan ' +
        '2. Write it down and Write it down and Write it down and Write it down and Write it… Then: 3. Rest' +
        '\n\n---\n\nSlug: other\nTitle: Title of other\nPublished: no date recorded\nPassage P2\n' +
        'Evidence to paraphrase (rewrite in your own words, do not copy wording): Short.',
    );
  });

  it('gives no id to a passage that cannot be shown, and still uses it as evidence', async () => {
    mockSearchChunks.mockResolvedValue([{ ...chunk('other', 'Short.'), chunkText: 'Changed since.' }]);

    const { context, evidence } = await assembleContext('q', { published });

    expect(context).toContain('Changed since.');
    expect(context).not.toContain('Passage');
    expect(evidence.notes.size).toBe(1);
  });

  it('covers the open note, cited or not', async () => {
    const openNote = { slug: 'other', title: 'Title of other', takeaway: 'T.', embedding: [2] };
    mockSearchChunks.mockImplementation(async (_embedding, _limit, slug) =>
      slug ? [chunk('other', 'Short.')] : [chunk('docs', body)],
    );

    const added = await assembleContext('What do agents need?', { openNote, published });
    expect(added.citedSlugs).toEqual(['docs']);
    expect([...added.evidence.notes.keys()]).toEqual(['docs', 'other']);
    const about = await assembleContext('What is this note about?', { openNote, published });
    expect([...about.evidence.passages.values()].map(({ quote }) => quote.text)).toEqual(['Short.']);
  });

  describe('"What should I read after this one?" with an open note', () => {
    const question = 'What should I read after this one?';
    const openNote = { slug: 'open', title: 'Title of open', takeaway: 'T.', embedding: [2] };
    const linked = [
      text('newer', 'Builds on [[open]].', null),
      text('open', 'See [[docs]], [[a-draft]] and [[docs|again]].', null),
      text('docs', 'See [[open]].', null),
      text('unlinked', 'About something else, and [[docs]].', null),
    ];

    it('gives the notes it is linked with, by takeaway, without searching', async () => {
      mockSearchChunks.mockResolvedValue([chunk('open', 'Short.')]);

      const { context, citedSlugs, confidence, evidence } = await assembleContext(question, {
        openNote,
        published: linked,
        previous: { question: 'And pasta?', notes: [{ slug: 'unlinked', title: 'Title of unlinked' }] },
      });

      expect(citedSlugs).toEqual(['open', 'docs', 'newer']);
      expect([...evidence.notes.keys()]).toEqual(['open', 'docs', 'newer']);
      expect(confidence.tier).toBe('high');
      expect(context).toContain('is reading it now. The other notes below are linked with it.');
      expect(context).toContain('Slug: docs\nTitle: Title of docs\nPublished: no date recorded\nTakeaway to');
      expect(context).not.toMatch(/a-draft|Builds on/);
      expect(mockEmbedText).not.toHaveBeenCalled();
      expect(mockSearchChunks.mock.calls.every(([, , slug]) => slug === 'open')).toBe(true);
    });

    it('gives five notes at most', async () => {
      const many = Array.from({ length: 8 }, (_, i) => text(`note-${i}`, 'See [[open]].', null));
      const { citedSlugs } = await assembleContext(question, { openNote, published: [...linked, ...many] });
      expect(citedSlugs).toHaveLength(5);
    });

    it.each([
      ['another question', 'What should I read after this step fails?', openNote, linked],
      ['a note without links', question, openNote, [text('open', 'No links.', null), text('docs', 'None.', null)]],
      ['no open note', question, null, linked],
    ])('searches as before for %s', async (_name, asked, note, published) => {
      mockSearchChunks.mockResolvedValue([chunk('unlinked', 'Found.')]);

      const { context } = await assembleContext(asked, { openNote: note, published });

      expect(mockEmbedText).toHaveBeenCalled();
      expect(context).not.toContain('are linked with it');
    });
  });

  it('covers every note in the catalog block, not only the cited ones', () => {
    const notes = Array.from({ length: 5 }, (_, i) => text(`note-${i}`, 'Body text.', null));
    const catalog = buildCatalogContext('recent', notes, notes)!;

    expect(catalog.citedNotes).toHaveLength(3);
    expect(catalog.evidence.notes.size).toBe(5);
    expect(catalog.evidence.passages.size).toBe(0);
    expect(catalog.context).not.toContain('Body text.');
  });
});

describe('assembleContext — citedNotes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEmbedText.mockResolvedValue([0.1, 0.2, 0.3]);
    mockSearchLexical.mockResolvedValue([]);
  });

  it('populates citedNotes with slug and title from semantic chunks', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1, chunkB1]);

    const result = await assembleContext('vector search');

    expect(result.citedNotes).toEqual([
      {
        slug: 'vector-search',
        title: 'Vector Search',
        snippet: 'Use pgvector cosine search for RAG retrieval.',
      },
      {
        slug: 'rag-pipeline',
        title: 'RAG Pipeline',
        snippet: 'Retrieval-augmented generation combines search with LLMs.',
      },
    ]);
  });

  it('derives semantic citedNotes snippet from the best (first) chunk only', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1, chunkA2]);

    const result = await assembleContext('vector indexing');

    expect(result.citedNotes).toEqual([
      {
        slug: 'vector-search',
        title: 'Vector Search',
        snippet: 'Use pgvector cosine search for RAG retrieval.',
      },
    ]);
  });

  it('citedSlugs mirrors the slug order in citedNotes', async () => {
    mockSearchChunks.mockResolvedValue([chunkA1, chunkB1]);

    const result = await assembleContext('test');

    expect(result.citedSlugs).toEqual(result.citedNotes.map((n) => n.slug));
  });

  it('populates citedNotes from lexical-only notes', async () => {
    mockSearchChunks.mockResolvedValue([]);
    mockSearchLexical.mockResolvedValue([lexicalNoteC]);

    const result = await assembleContext('language models');

    expect(result.citedNotes).toEqual([
      {
        slug: 'llm-basics',
        title: 'LLM Basics',
        snippet: 'Language models predict the next token.',
      },
    ]);
  });

  it('falls back to the note title for lexical-only citedNotes snippet when takeaway is missing', async () => {
    const noTakeaway = { ...lexicalNoteC, takeaway: null };
    mockSearchChunks.mockResolvedValue([]);
    mockSearchLexical.mockResolvedValue([noTakeaway]);

    const result = await assembleContext('language models');

    expect(result.citedNotes).toEqual([
      { slug: 'llm-basics', title: 'LLM Basics', snippet: 'LLM Basics' },
    ]);
  });

  it('returns empty citedNotes when no notes are retrieved', async () => {
    mockSearchChunks.mockResolvedValue([]);
    mockSearchLexical.mockResolvedValue([]);

    const result = await assembleContext('unknown topic');

    expect(result.citedNotes).toEqual([]);
    expect(result.confidence.tier).toBe('low');
  });
});

describe('buildChatSources', () => {
  it('returns slug, title, and snippet for each safe cited note', () => {
    const result = buildChatSources([
      { slug: 'vector-search', title: 'Vector Search', snippet: 'A safe excerpt.' },
    ]);

    expect(result).toEqual([
      { slug: 'vector-search', title: 'Vector Search', snippet: 'A safe excerpt.' },
    ]);
  });

  it('drops notes with an unsafe slug', () => {
    const result = buildChatSources([
      { slug: 'valid-note', title: 'Valid Note', snippet: 'Safe excerpt.' },
      { slug: 'BAD_SLUG!', title: 'Bad Slug', snippet: 'Unsafe slug excerpt.' },
    ]);

    expect(result).toEqual([{ slug: 'valid-note', title: 'Valid Note', snippet: 'Safe excerpt.' }]);
  });

  it('drops notes with an empty snippet', () => {
    const result = buildChatSources([{ slug: 'valid-note', title: 'Valid Note', snippet: '' }]);

    expect(result).toEqual([]);
  });

  it('returns an empty array when no cited notes are provided', () => {
    expect(buildChatSources([])).toEqual([]);
  });
});

describe('detectCatalogIntent', () => {
  it.each([
    'What is the most recent note that the author wrote about?',
    'what is your latest note',
    'Whats the newest post?',
    'show me your last article',
    'What have you written recently?',
    'what did you publish lately',
    'When did you last write?',
  ])('classifies %j as a recency question', (message) => {
    expect(detectCatalogIntent(message)).toBe('recent');
  });

  it.each([
    'How many notes have you written?',
    'how many posts are there',
    'What is the total number of notes?',
  ])('classifies %j as a count question', (message) => {
    expect(detectCatalogIntent(message)).toBe('count');
  });

  it.each([
    'List your notes',
    'show me all your posts',
    'What notes do you have?',
    'what articles have you written',
    'What have you written about?',
    'What topics do you cover?',
    'What is this site about?',
  ])('classifies %j as a listing question', (message) => {
    expect(detectCatalogIntent(message)).toBe('list');
  });

  it.each([
    // Topical questions that merely contain a catalog-ish word must reach RAG.
    'What are your recent thoughts on agents?',
    'What have you written about agent infrastructure?',
    'How many agents does the loop spawn?',
    'What is the last step in the workflow?',
    'Tell me about documentation',
    '',
  ])('leaves %j on the retrieval path', (message) => {
    expect(detectCatalogIntent(message)).toBeNull();
  });
});

describe('buildCatalogContext', () => {
  const notes = [
    {
      slug: 'newest-note',
      title: 'The Newest Note',
      takeaway: 'Agents need real interfaces.',
      category: 'agents',
      publishedAt: new Date('2026-09-18T00:00:00.000Z'),
    },
    {
      slug: 'older-note',
      title: 'An Older Note',
      takeaway: 'Loops beat one-shot prompts.',
      category: 'practice',
      publishedAt: new Date('2026-06-22T00:00:00.000Z'),
    },
  ];

  it('returns null when nothing is published', () => {
    expect(buildCatalogContext('recent', [])).toBeNull();
  });

  it('lists notes in the given order with dates and takeaways', () => {
    const catalog = buildCatalogContext('recent', notes);

    expect(catalog).not.toBeNull();
    expect(catalog!.context).toContain('Total published notes: 2');
    expect(catalog!.context).toContain('1. Title: The Newest Note');
    expect(catalog!.context).toContain('Published: 2026-09-18');
    expect(catalog!.context).toContain('2. Title: An Older Note');
    expect(catalog!.context).toContain('Agents need real interfaces.');
    expect(catalog!.totalPublished).toBe(2);
  });

  it('carries a per-intent instruction that forbids a no-note answer', () => {
    for (const intent of ['recent', 'count', 'list'] as const) {
      const catalog = buildCatalogContext(intent, notes);
      expect(catalog!.instruction).toContain('Never claim you lack a note on this.');
    }
  });

  it('never includes note bodies', () => {
    const catalog = buildCatalogContext('list', notes);
    expect(catalog!.context).not.toContain('body');
  });

  it('exposes cited notes for the source-popup contract', () => {
    const catalog = buildCatalogContext('recent', notes);

    expect(catalog!.citedNotes).toEqual([
      { slug: 'newest-note', title: 'The Newest Note', snippet: 'Agents need real interfaces.' },
      { slug: 'older-note', title: 'An Older Note', snippet: 'Loops beat one-shot prompts.' },
    ]);
  });

  it('limits a recency answer to the notes it is actually about', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({
      slug: `note-${i}`,
      title: `Note ${i}`,
      takeaway: 'A takeaway.',
      category: null,
      publishedAt: new Date('2026-01-01T00:00:00.000Z'),
    }));

    const recent = buildCatalogContext('recent', many);
    const list = buildCatalogContext('list', many);

    expect(recent!.citedNotes).toHaveLength(3);
    expect(recent!.citedNotes[0].slug).toBe('note-0');
    // The prompt block still describes the whole enumerated slice.
    expect(recent!.context).toContain('6. Title: Note 5');
    // A listing answer genuinely spans everything enumerated.
    expect(list!.citedNotes).toHaveLength(6);
  });

  it('caps the enumerated slice and says so', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      slug: `note-${i}`,
      title: `Note ${i}`,
      takeaway: null,
      category: null,
      publishedAt: new Date('2026-01-01T00:00:00.000Z'),
    }));

    const catalog = buildCatalogContext('list', many);

    expect(catalog!.totalPublished).toBe(12);
    expect(catalog!.citedNotes).toHaveLength(8);
    expect(catalog!.context).toContain('Total published notes: 12');
    expect(catalog!.context).toContain('Showing the 8 most recent.');
  });

  it('handles a missing publication date and takeaway', () => {
    const catalog = buildCatalogContext('recent', [
      { slug: 'bare', title: 'Bare Note', takeaway: null, category: null, publishedAt: null },
    ]);

    expect(catalog!.context).toContain('Published: unpublished date');
    expect(catalog!.citedNotes[0].snippet).toBe('Bare Note');
  });
});

describe('buildCatalogFallbackResponse', () => {
  const catalog = buildCatalogContext('recent', [
    {
      slug: 'newest-note',
      title: 'The Newest Note',
      takeaway: 'Agents need real interfaces.',
      category: 'agents',
      publishedAt: new Date('2026-09-18T00:00:00.000Z'),
    },
  ])!;

  it('names the newest note for a recency question', () => {
    const text = buildCatalogFallbackResponse(catalog);
    expect(text).toContain('The Newest Note');
    expect(text).not.toContain("I don't have a note on that yet");
  });

  it('states the total for a count question', () => {
    const text = buildCatalogFallbackResponse({ ...catalog, intent: 'count', totalPublished: 6 });
    expect(text).toContain('6 published notes');
  });

  it('uses the singular for a one-note corpus', () => {
    const text = buildCatalogFallbackResponse({ ...catalog, intent: 'count' });
    expect(text).toContain('1 published note right now');
    expect(text).toContain('Ask me about it');
  });
});
