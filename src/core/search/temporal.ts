/**
 * Temporal decay scoring.
 * Content that was updated more recently gets a boost.
 * Uses exponential decay based on a configurable half-life (default 180 days).
 */

import { config } from '../../config/index.js';

export interface ScoredChunk {
  chunkId: string;
  score: number;
  sourceUrl: string;
  content: string;
  title: string;
  spaceTitle: string;
  updatedAt: string;
  chunkIndex: number;
}

/**
 * Apply exponential temporal decay to chunk scores.
 * boost = base_score * (0.5 ^ (age_days / half_life_days))
 *
 * This means content at half_life_days gets a 0.5x multiplier.
 * Content from today gets ~1.0x (full score).
 * Content from 1 year ago (if half_life=180) gets ~0.25x.
 */
export function applyTemporalDecay(chunks: ScoredChunk[]): ScoredChunk[] {
  const now = Date.now();

  return chunks.map((chunk) => {
    const updatedAtMs = new Date(chunk.updatedAt).getTime();
    const ageDays = (now - updatedAtMs) / (24 * 60 * 60 * 1000);
    const decayFactor = Math.pow(0.5, ageDays / config.HALF_LIFE_DAYS);

    return {
      ...chunk,
      score: chunk.score * decayFactor,
    };
  });
}