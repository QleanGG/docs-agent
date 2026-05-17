import 'dotenv/config';
import { z } from 'zod';

const EnvSchema = z.object({
  // Slack (required for Slack adapter, optional for HTTP-only testing)
  SLACK_BOT_TOKEN: z.string().optional(),
  SLACK_APP_TOKEN: z.string().optional(),
  SLACK_ALLOWED_CHANNEL_ID: z.string().optional(),

  // Ollama
  OLLAMA_BASE_URL: z.string().url().default('http://localhost:11434'),
  OLLAMA_EMBEDDING_MODEL: z.string().default('mxbai-embed-large'),
  OLLAMA_LLM_MODEL: z.string().default('llama3.2:3b'),

  // Qdrant
  QDRANT_HOST: z.string().default('localhost'),
  QDRANT_PORT: z.coerce.number().default(6333),
  QDRANT_COLLECTION: z.string().default('docs_kb'),

  // GitBook
  GITBOOK_API_TOKEN: z.string().optional(),
  GITBOOK_ORG: z.string().default('netnut'),

  // Search tuning
  DENSE_WEIGHT: z.coerce.number().default(0.7),
  SPARSE_WEIGHT: z.coerce.number().default(0.3),
  HALF_LIFE_DAYS: z.coerce.number().default(180),
  RETRIEVAL_TOP_K_INITIAL: z.coerce.number().default(20),
  RETRIEVAL_TOP_K_FINAL: z.coerce.number().default(5),
  CHUNK_TARGET_TOKENS: z.coerce.number().default(500),
  CHUNK_OVERLAP_TOKENS: z.coerce.number().default(50),

  // Logging
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  SQLITE_PATH: z.string().default('./data/kb.sqlite'),
});

export const config = EnvSchema.parse(process.env);

export type Config = z.infer<typeof EnvSchema>;