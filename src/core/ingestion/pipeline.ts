/**
 * Main ingestion orchestrator.
 * Runs: GitBook → chunk → embed → upsert Qdrant.
 * Logs results to SQLite.
 */

import { logger } from '../../shared/logger.js';
import { fetchAllContent, type GitBookPage } from './gitbook.js';
import { chunkMarkdown } from './chunker.js';
import { embedChunks } from './embedder.js';
import { upsertPoints, ensureCollection, deleteBySourceUrl } from './qdrant.js';
import { getDb, stmts } from '../../db/index.js';

export interface IngestionResult {
  totalPages: number;
  totalChunks: number;
  durationMs: number;
}

export async function runIngestion(): Promise<IngestionResult> {
  const start = Date.now();
  const db = getDb();

  logger.info('Starting ingestion pipeline');

  // Ensure collection exists
  await ensureCollection();

  // Fetch all GitBook pages
  const pages: GitBookPage[] = [];
  try {
    const allPages = await fetchAllContent();
    pages.push(...allPages);
  } catch (err) {
    const durationMs = Date.now() - start;
    stmts.insertIngestionRun(db).run(
      'gitbook:all',
      0,
      0,
      durationMs,
      'failed',
      String(err)
    );
    throw err;
  }

  // Process each page
  let totalChunks = 0;
  for (const page of pages) {
    try {
      // Delete existing chunks for this source URL (idempotent)
      await deleteBySourceUrl(page.url);

      // Chunk the markdown content
      const rawChunks = chunkMarkdown(page.content, page.url);
      if (rawChunks.length === 0) continue;

      // Embed chunks
      const embeddings = await embedChunks(
        rawChunks.map((c) => ({ chunkId: c.chunkId, content: c.content, tokenCount: c.tokenCount }))
      );

      // Build Qdrant points
      const points = embeddings.map((emb) => {
        const chunk = rawChunks.find((c) => c.chunkId === emb.chunkId)!;
        return {
          id: emb.chunkId,
          vector: emb.embedding,
          payload: {
            source_url: page.url,
            chunk_index: chunk.chunkIndex,
            content: chunk.content,
            title: page.title,
            space_title: page.spaceTitle,
            updated_at: page.updatedAt,
          },
        };
      });

      await upsertPoints(points);
      totalChunks += points.length;
    } catch (err) {
      logger.error({ pageUrl: page.url, err }, 'Failed to ingest page');
    }
  }

  const durationMs = Date.now() - start;

  // Log success
  stmts.insertIngestionRun(db).run(
    'gitbook:all',
    pages.length,
    totalChunks,
    durationMs,
    'success',
    null
  );

  logger.info({ pages: pages.length, chunks: totalChunks, durationMs }, 'Ingestion complete');
  return { totalPages: pages.length, totalChunks, durationMs };
}