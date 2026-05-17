/**
 * Ollama embeddings client.
 * Uses the Ollama API to generate embeddings for text chunks.
 */

import { config } from '../../config/index.js';
import { logger } from '../../shared/logger.js';

export interface EmbeddingResult {
  chunkId: string;
  embedding: number[];
  tokenCount: number;
}

async function ollamaEmbed(text: string): Promise<number[]> {
  const url = `${config.OLLAMA_BASE_URL}/api/embeddings`;
  const body = {
    model: config.OLLAMA_EMBEDDING_MODEL,
    prompt: text,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    logger.error({ url, status: res.status, response: errText }, 'Ollama embed request failed');
    throw new Error(`Ollama embeddings API error: ${res.status}`);
  }

  const data = (await res.json()) as { embedding: number[] };
  return data.embedding;
}

export async function embedChunks(
  chunks: Array<{ chunkId: string; content: string; tokenCount: number }>
): Promise<EmbeddingResult[]> {
  logger.info({ count: chunks.length, model: config.OLLAMA_EMBEDDING_MODEL }, 'Embedding chunks');

  const results: EmbeddingResult[] = [];
  for (const chunk of chunks) {
    try {
      const embedding = await ollamaEmbed(chunk.content);
      results.push({
        chunkId: chunk.chunkId,
        embedding,
        tokenCount: chunk.tokenCount,
      });
    } catch (err) {
      logger.error({ chunkId: chunk.chunkId, err }, 'Failed to embed chunk');
      // Skip failed chunks rather than halting entire pipeline
    }
  }

  logger.info({ success: results.length, failed: chunks.length - results.length }, 'Embedding complete');
  return results;
}