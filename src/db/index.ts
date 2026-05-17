import Database, { type Statement } from 'better-sqlite3';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { config } from '../config/index.js';
import { logger } from '../shared/logger.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

let db: Database.Database;

export function getDb(): Database.Database {
  if (!db) {
    const dbPath = config.SQLITE_PATH;
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    logger.info({ dbPath }, 'Opened SQLite database');
  }
  return db;
}

export function initDb(): void {
  const db = getDb();
  const schemaPath = resolve(__dirname, 'schema.sql');
  const schema = readFileSync(schemaPath, 'utf-8');
  db.exec(schema);
  logger.info('Database schema initialized');
}

// Prepared statements for common operations
export const stmts: {
  insertQueryLog: (db: Database.Database) => Statement<[string, string, string, string, number | null]>;
  insertFeedback: (db: Database.Database) => Statement<[number, number, string | null]>;
  insertIngestionRun: (db: Database.Database) => Statement<[string, number, number, number | null, string, string | null]>;
  getRecentQueries: (db: Database.Database) => Statement<[number]>;
} = {
  insertQueryLog: (db: Database.Database) =>
    db.prepare<[string, string, string, string, number | null]>(`
      INSERT INTO query_log (query_text, retrieved_chunks, answer_text, model_used, generation_time_ms)
      VALUES (?, ?, ?, ?, ?)
    `),

  insertFeedback: (db: Database.Database) =>
    db.prepare<[number, number, string | null]>(`
      INSERT INTO feedback (query_log_id, rating, comment)
      VALUES (?, ?, ?)
    `),

  insertIngestionRun: (db: Database.Database) =>
    db.prepare<[string, number, number, number | null, string, string | null]>(`
      INSERT INTO ingestion_runs (source, pages_ingested, chunks_created, duration_ms, status, error_message)
      VALUES (?, ?, ?, ?, ?, ?)
    `),

  getRecentQueries: (db: Database.Database) =>
    db.prepare<number>(`
      SELECT * FROM query_log ORDER BY created_at DESC LIMIT ?
    `),
};

export interface QueryLog {
  id: number;
  query_text: string;
  retrieved_chunks: string;
  answer_text: string;
  model_used: string;
  generation_time_ms: number | null;
  created_at: string;
}

export interface Feedback {
  id: number;
  query_log_id: number;
  rating: number;
  comment: string | null;
  created_at: string;
}

export interface IngestionRun {
  id: number;
  source: string;
  pages_ingested: number;
  chunks_created: number;
  duration_ms: number | null;
  status: string;
  error_message: string | null;
  created_at: string;
}