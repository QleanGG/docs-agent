/**
 * Fastify HTTP server entry point.
 * Provides REST endpoints for the KB tools.
 * Can run standalone without Slack.
 */

import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import { config } from './config/index.js';
import { logger } from './shared/logger.js';
import { initDb } from './db/index.js';
import { hybridSearch } from './core/search/hybrid.js';
import { generateAnswer } from './core/generation/chain.js';
import { getDb, stmts } from './db/index.js';
import type { ScoredChunk } from './core/search/temporal.js';

const fastify = Fastify({ logger: true });

await fastify.register(cors, { origin: true });
await fastify.register(fastifySwagger, {
  openapi: { info: { title: 'Docs Agent API', version: '0.1.0' } },
});
await fastify.register(fastifySwaggerUi, { prefix: '/docs' });

// Health check
fastify.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

// REST endpoint: answer a question
fastify.post<{ Body: { query: string } }>('/api/answer', async (req, reply) => {
  const { query } = req.body;

  if (!query || typeof query !== 'string') {
    return reply.status(400).send({ error: 'query is required' });
  }

  try {
    const chunks = await hybridSearch(query);
    if (chunks.length === 0) {
      return reply.send({
        answer: "I couldn't find relevant information in the knowledge base.",
        sources: [],
        model_used: config.OLLAMA_LLM_MODEL,
      });
    }

    const { answer, modelUsed, generationTimeMs } = await generateAnswer(query, chunks);

    // Log to SQLite
    const db = getDb();
    stmts.insertQueryLog(db).run(
      query,
      JSON.stringify(chunks.map((c: ScoredChunk) => ({
        chunk_id: c.chunkId,
        content: c.content,
        source_url: c.sourceUrl,
        score: c.score,
      }))),
      answer,
      modelUsed,
      generationTimeMs
    );

    return reply.send({
      answer,
      sources: chunks.map((c: ScoredChunk) => ({
        title: c.title,
        url: c.sourceUrl,
        score: c.score,
      })),
      model_used: modelUsed,
      generation_time_ms: generationTimeMs,
    });
  } catch (err) {
    logger.error({ query, err }, 'Answer endpoint error');
    return reply.status(500).send({ error: String(err) });
  }
});

// REST endpoint: search only (no generation)
fastify.post<{ Body: { query: string; topK?: number } }>('/api/search', async (req, reply) => {
  const { query, topK } = req.body;

  if (!query || typeof query !== 'string') {
    return reply.status(400).send({ error: 'query is required' });
  }

  try {
    const chunks = await hybridSearch(query, { topK: topK ?? config.RETRIEVAL_TOP_K_INITIAL });
    return reply.send({
      results: chunks.map((c: ScoredChunk) => ({
        chunk_id: c.chunkId,
        title: c.title,
        url: c.sourceUrl,
        content: c.content,
        score: c.score,
        updated_at: c.updatedAt,
      })),
    });
  } catch (err) {
    logger.error({ query, err }, 'Search endpoint error');
    return reply.status(500).send({ error: String(err) });
  }
});

// REST endpoint: submit feedback
fastify.post<{ Body: { query_log_id: number; rating: number; comment?: string } }>(
  '/api/feedback',
  async (req, reply) => {
    const { query_log_id, rating, comment } = req.body;

    if (!query_log_id || ![-1, 1].includes(rating)) {
      return reply.status(400).send({ error: 'query_log_id and rating (±1) are required' });
    }

    try {
      const db = getDb();
      stmts.insertFeedback(db).run(query_log_id, rating, comment ?? null);
      return reply.send({ status: 'ok' });
    } catch (err) {
      logger.error({ query_log_id, rating, err }, 'Feedback endpoint error');
      return reply.status(500).send({ error: String(err) });
    }
  }
);

// REST endpoint: list indexed sources
fastify.get('/api/sources', async (_req, reply) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT source_url as url, title, space_title, MAX(created_at) as updated_at
       FROM chunks
       GROUP BY source_url`
    )
    .all() as Array<{ url: string; title: string; space_title: string; updated_at: string }>;

  return reply.send({ sources: rows });
});

async function start() {
  initDb();
  await fastify.listen({ port: 3000, host: '0.0.0.0' });
  logger.info('Fastify server listening on :3000');
}

start().catch((err) => {
  logger.error({ err }, 'Failed to start server');
  process.exit(1);
});

export { fastify };