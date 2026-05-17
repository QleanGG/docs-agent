/**
 * LangChain chain for answer generation.
 * Uses Ollama (llama3.1) to generate answers from retrieved context.
 */

import { config } from '../../config/index.js';
import { logger } from '../../shared/logger.js';
import { buildSystemPrompt, formatContextChunks } from './prompt.js';
import type { ScoredChunk } from '../search/temporal.js';

async function ollamaGenerate(prompt: string): Promise<string> {
  const url = `${config.OLLAMA_BASE_URL}/api/chat`;
  const body = {
    model: config.OLLAMA_LLM_MODEL,
    messages: [
      {
        role: 'system',
        content: prompt,
      },
      {
        role: 'user',
        content: 'Answer the user question based on the context provided.',
      },
    ],
    stream: false,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    logger.error({ status: res.status, response: errText }, 'Ollama generate request failed');
    throw new Error(`Ollama chat API error: ${res.status}`);
  }

  const data = (await res.json()) as { message: { content: string } };
  return data.message.content;
}

export interface GenerationResult {
  answer: string;
  chunks: ScoredChunk[];
  modelUsed: string;
  generationTimeMs: number;
}

export async function generateAnswer(
  query: string,
  chunks: ScoredChunk[]
): Promise<GenerationResult> {
  const start = Date.now();

  const context = formatContextChunks(chunks);
  const systemPrompt = buildSystemPrompt(context, new Date().toISOString().split('T')[0]);

  const answer = await ollamaGenerate(systemPrompt);
  const generationTimeMs = Date.now() - start;

  logger.info({ query, chunkCount: chunks.length, generationTimeMs }, 'Generated answer');

  return {
    answer,
    chunks,
    modelUsed: config.OLLAMA_LLM_MODEL,
    generationTimeMs,
  };
}