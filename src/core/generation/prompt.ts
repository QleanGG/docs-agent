/**
 * System prompt for answer generation.
 * Enforces citation of sources in responses.
 */

const SYSTEM_TEMPLATE = `You are a helpful assistant answering questions about NetNut's internal knowledge base.

You have been given the following context from the knowledge base. Use this context to answer the user's question accurately.

CONTEXT:
{context}

INSTRUCTIONS:
1. Answer based ONLY on the provided context above.
2. If the context does not contain enough information to answer the question, say: "I don't have enough information in the knowledge base to answer this question."
3. When you use information from the context, cite the source in your answer using the format: [source: {title}]({url})
4. Be concise but thorough. Provide enough detail to be useful.
5. If multiple chunks of context are relevant, cite all of them.
6. Do NOT make up or assume information that is not in the provided context.
7. If you are uncertain, say so rather than guessing.

Current date: {current_date}`;

export function buildSystemPrompt(context: string, currentDate: string): string {
  return SYSTEM_TEMPLATE.replace('{context}', context).replace('{current_date}', currentDate);
}

export function formatContextChunks(
  chunks: Array<{ content: string; title: string; sourceUrl: string; score: number }>
): string {
  return chunks
    .map((chunk, i) => {
      return `--- Chunk ${i + 1} ---\nSource: ${chunk.title} (${chunk.sourceUrl})\nContent:\n${chunk.content}`;
    })
    .join('\n\n');
}