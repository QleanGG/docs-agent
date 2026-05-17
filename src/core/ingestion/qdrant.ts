/**
 * Qdrant vector database operations.
 * Handles upserting chunks with metadata (for filtering) and metadata storage.
 *
 * Uses the Qdrant REST API (v1.20+).
 * Points have a payload with: source_url, chunk_index, content, title, space_title, updated_at
 */

import { config } from '../../config/index.js';
import { logger } from '../../shared/logger.js';

const QDRANT_URL = `http://${config.QDRANT_HOST}:${config.QDRANT_PORT}`;

export interface QdrantPoint {
  id: string;
  vector: number[];
  payload: {
    source_url: string;
    chunk_index: number;
    content: string;
    title: string;
    space_title: string;
    updated_at: string;
  };
}

async function qdrantRequest(path: string, options: RequestInit = {}): Promise<unknown> {
  const url = `${QDRANT_URL}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Qdrant API error: ${res.status} ${res.statusText} — ${body}`);
  }

  if (res.status === 204) return null;
  return res.json();
}

export async function ensureCollection(): Promise<void> {
  // Check if collection exists
  try {
    await qdrantRequest(`/collections/${config.QDRANT_COLLECTION}`);
    logger.info({ collection: config.QDRANT_COLLECTION }, 'Collection already exists');
    return;
  } catch {
    // Collection doesn't exist, create it
  }

  logger.info({ collection: config.QDRANT_COLLECTION }, 'Creating Qdrant collection');

  // Get embedding dimension from Ollama
  const testEmbed = await fetch(`${config.OLLAMA_BASE_URL}/api/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: config.OLLAMA_EMBEDDING_MODEL, prompt: 'test' }),
  });
  const { embedding } = (await testEmbed.json()) as { embedding: number[] };
  const dim = embedding.length;

  await qdrantRequest('/collections', {
    method: 'POST',
    body: JSON.stringify({
      collection_name: config.QDRANT_COLLECTION,
      vectors: {
        size: dim,
        distance: 'Cosine',
      },
    }),
  });

  logger.info({ collection: config.QDRANT_COLLECTION, dimension: dim }, 'Collection created');
}

export async function upsertPoints(points: QdrantPoint[]): Promise<void> {
  if (points.length === 0) return;

  const payload = {
    points: points.map((p) => ({
      id: p.id,
      vector: p.vector,
      payload: p.payload,
    })),
  };

  await qdrantRequest(`/collections/${config.QDRANT_COLLECTION}/points`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

  logger.info({ count: points.length }, 'Upserted points to Qdrant');
}

export async function deleteBySourceUrl(sourceUrl: string): Promise<void> {
  await qdrantRequest(`/collections/${config.QDRANT_COLLECTION}/points/delete`, {
    method: 'POST',
    body: JSON.stringify({
      filter: {
        must: [
          {
            key: 'source_url',
            match: { value: sourceUrl },
          },
        ],
      },
    }),
  });

  logger.info({ sourceUrl }, 'Deleted existing points for source_url');
}