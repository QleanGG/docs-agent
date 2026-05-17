/**
 * Slack event handlers for /ask, reactions, and feedback.
 */

import { logger } from '../../shared/logger.js';
import { hybridSearch } from '../../core/search/hybrid.js';
import { generateAnswer } from '../../core/generation/chain.js';
import { getDb, stmts } from '../../db/index.js';
import type { ScoredChunk } from '../../core/search/temporal.js';

export async function handleAskCommand({ ack, client, command }: any): Promise<void> {
  await ack();

  const query = command.text.trim();
  if (!query) {
    await client.chat.postMessage({
      channel: command.channel_id,
      text: 'Usage: `/ask <your question>`',
    });
    return;
  }

  // Confirm processing
  await client.chat.postMessage({
    channel: command.channel_id,
    text: `🔍 Searching the knowledge base for: "${query}"...`,
    thread_ts: command.ts,
  });

  try {
    // Run RAG pipeline
    const chunks = await hybridSearch(query);
    if (chunks.length === 0) {
      await client.chat.postMessage({
        channel: command.channel_id,
        text: "I couldn't find relevant information in the knowledge base for your question.",
        thread_ts: command.ts,
      });
      return;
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

    // Format answer with citations
    const formattedAnswer = formatAnswerWithCitations(answer, chunks);

    await client.chat.postMessage({
      channel: command.channel_id,
      text: formattedAnswer,
      thread_ts: command.ts,
    });

    // Add reaction buttons for feedback
    await client.chat.postMessage({
      channel: command.channel_id,
      text: `_Answered by ${modelUsed} in ${generationTimeMs}ms. Was this helpful?_`,
      thread_ts: command.ts,
    });

  } catch (err) {
    logger.error({ query, err }, 'Failed to process /ask command');
    await client.chat.postMessage({
      channel: command.channel_id,
      text: `⚠️ Sorry, I encountered an error: ${String(err)}`,
      thread_ts: command.ts,
    });
  }
}

function formatAnswerWithCitations(
  answer: string,
  chunks: ScoredChunk[]
): string {
  const sources = chunks
    .map((c) => `<${c.sourceUrl}|${c.title}>`)
    .filter((v, i, a) => a.indexOf(v) === i) // dedupe
    .slice(0, 3);

  if (sources.length === 0) return answer;

  return `${answer}\n\n📚 Sources:\n${sources.map((s) => `• ${s}`).join('\n')}`;
}

export async function handleReaction({ ack, body }: any): Promise<void> {
  await ack();
  const reaction = body.actions[0]?.action_id;
  const rating = reaction === 'thumbs_up' ? 1 : -1;

  logger.info({ rating, message: body.message?.text }, 'Feedback reaction received');
}

export async function handleFeedback({ ack, client, command }: any): Promise<void> {
  await ack();

  const text = command.text.trim();
  if (!text) {
    await client.chat.postMessage({
      channel: command.channel_id,
      text: 'Usage: `/feedback <your comment>` — reply to add feedback on the last answer.',
    });
    return;
  }

  await client.chat.postMessage({
    channel: command.channel_id,
    text: 'Thank you for your feedback! 🙏',
    thread_ts: command.ts,
  });
}