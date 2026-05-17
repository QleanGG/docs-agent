/**
 * Token-based text chunking with overlap.
 * Chunk IDs are deterministic: SHA256(source_url + ":" + chunk_index)
 * This ensures idempotent re-ingestion.
 */

import { createHash } from 'crypto';
import { config } from '../../config/index.js';

export interface TextChunk {
  chunkId: string;
  content: string;
  sourceUrl: string;
  chunkIndex: number;
  tokenCount: number;
}

function mergeTokens(tokens: string[]): string {
  return tokens.join(' ');
}

export function chunkText(
  text: string,
  sourceUrl: string,
  options: {
    targetTokens?: number;
    overlapTokens?: number;
  } = {}
): TextChunk[] {
  const targetTokens = options.targetTokens ?? config.CHUNK_TARGET_TOKENS;
  const overlapTokens = options.overlapTokens ?? config.CHUNK_OVERLAP_TOKENS;

  const words = text.split(/\s+/).filter(Boolean);
  const totalTokens = words.length;

  if (totalTokens === 0) return [];

  const chunks: TextChunk[] = [];
  let start = 0;
  let chunkIndex = 0;

  while (start < totalTokens) {
    const end = Math.min(start + targetTokens, totalTokens);
    const chunkWords = words.slice(start, end);
    const content = mergeTokens(chunkWords);

    const idInput = `${sourceUrl}:${chunkIndex}`;
    const chunkId = createHash('sha256').update(idInput).digest('hex').slice(0, 32);

    chunks.push({
      chunkId,
      content,
      sourceUrl,
      chunkIndex,
      tokenCount: chunkWords.length,
    });

    const advanceBy = targetTokens - overlapTokens;
    start += Math.max(advanceBy, 1);
    chunkIndex++;
  }

  return chunks;
}

/**
 * Chunk a markdown document, splitting on headers to preserve structure.
 */
export function chunkMarkdown(
  markdown: string,
  sourceUrl: string,
  options: { targetTokens?: number; overlapTokens?: number } = {}
): TextChunk[] {
  const sections = markdown.split(/(?=#+\s)/);
  const allChunks: TextChunk[] = [];

  for (const section of sections) {
    if (!section.trim()) continue;
    const chunks = chunkText(section, sourceUrl, options);
    allChunks.push(...chunks);
  }

  return allChunks.map((chunk, i) => ({ ...chunk, chunkIndex: i }));
}