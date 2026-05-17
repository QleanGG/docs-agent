/**
 * Hybrid search combining dense (vector) + sparse (BM25) retrieval.
 * Uses Reciprocal Rank Fusion (RRF) to combine rankings.
 *
 * Flow:
 * 1. Dense: vector similarity search in Qdrant (top_k initial)
 * 2. Sparse: BM25 over content field (re-embedded query)
 * 3. RRF fusion: combine rankings with configurable weights
 * 4. Apply temporal decay (temporal.ts)
 * 5. Return top_k final chunks
 */

import { config } from '../../config/index.js';
import { logger } from '../../shared/logger.js';
import { embedChunks } from '../ingestion/embedder.js';
import { applyTemporalDecay, type ScoredChunk } from './temporal.js';

const QDRANT_URL = `http://${config.QDRANT_HOST}:${config.QDRANT_PORT}`;

async function denseSearch(queryEmbedding: number[], topK: number): Promise<ScoredChunk[]> {
  const body = {
    vector: queryEmbedding,
    limit: topK,
    with_payload: true,
  };

  const res = await fetch(
    `${QDRANT_URL}/collections/${config.QDRANT_COLLECTION}/points/search`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );

  if (!res.ok) {
    throw new Error(`Qdrant search error: ${res.status}`);
  }

  const data = (await res.json()) as {
    result: Array<{ id: string; score: number; payload: Record<string, unknown> }>;
  };

  return data.result.map((r) => ({
    chunkId: r.id,
    score: r.score,
    sourceUrl: r.payload.source_url as string,
    content: r.payload.content as string,
    title: r.payload.title as string,
    spaceTitle: r.payload.space_title as string,
    updatedAt: r.payload.updated_at as string,
    chunkIndex: r.payload.chunk_index as number,
  }));
}

async function sparseSearch(queryEmbedding: number[], topK: number): Promise<ScoredChunk[]> {
  // BM25 via Qdrant's sparse vector (if available) or fallback to dense
  // For MVP without sparse index, fall back to dense search
  // In production, enable Qdrant sparse vector with bm25 scorer
  logger.debug('Sparse search requested — falling back to dense (BM25 not yet configured)');
  return denseSearch(queryEmbedding, topK);
}

/**
 * Reciprocal Rank Fusion — combines ranked lists.
 * rrf_score = 1 / (k + rank), where k=60 is a standard damping factor.
 */
function reciprocalRankFusion(
  results: Map<string, { chunk: ScoredChunk; rank: number }[]>,
  k = 60
): Map<string, number> {
  const scores = new Map<string, number>();

  for (const [, chunks] of results) {
    for (const { chunk, rank } of chunks) {
      const existing = scores.get(chunk.chunkId) ?? 0;
      scores.set(chunk.chunkId, existing + 1 / (k + rank));
    }
  }

  return scores;
}

export async function hybridSearch(
  query: string,
  options: { topK?: number; finalK?: number } = {}
): Promise<ScoredChunk[]> {
  const initialK = options.topK ?? config.RETRIEVAL_TOP_K_INITIAL;
  const finalK = options.finalK ?? config.RETRIEVAL_TOP_K_FINAL;

  logger.info({ query, initialK, finalK }, 'Starting hybrid search');

  // Embed query
  const embResults = await embedChunks([
    { chunkId: 'query', content: query, tokenCount: query.split(/\s+/).length },
  ]);
  const queryEmbedding = embResults[0]?.embedding;

  if (!queryEmbedding) {
    throw new Error('Failed to embed query');
  }

  // Run dense and sparse in parallel
  const [denseResults, sparseResults] = await Promise.all([
    denseSearch(queryEmbedding, initialK).catch(() => [] as ScoredChunk[]),
    sparseSearch(queryEmbedding, initialK).catch(() => [] as ScoredChunk[]),
  ]);

  // Combine rankings with RRF
  const rankings = new Map<string, { chunk: ScoredChunk; rank: number }[]>();
  denseResults.forEach((c, i) => {
    rankings.set(c.chunkId, [...(rankings.get(c.chunkId) ?? []), { chunk: c, rank: i }]);
  });
  sparseResults.forEach((c, i) => {
    rankings.set(c.chunkId, [...(rankings.get(c.chunkId) ?? []), { chunk: c, rank: i }]);
  });

  const fused = reciprocalRankFusion(rankings);

  // Sort by fused score and apply temporal decay
  const allChunks = new Map<string, ScoredChunk>();
  for (const chunk of [...denseResults, ...sparseResults]) {
    allChunks.set(chunk.chunkId, chunk);
  }

  const sorted = [...fused.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, initialK)
    .map(([chunkId]) => allChunks.get(chunkId)!);

  // Apply temporal decay
  const decayed = applyTemporalDecay(sorted);

  logger.info({ initialHits: sorted.length, finalHits: decayed.length }, 'Hybrid search complete');

  return decayed.slice(0, finalK);
}