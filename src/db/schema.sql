-- Audit log for queries and retrieved chunks
CREATE TABLE IF NOT EXISTS query_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  query_text TEXT NOT NULL,
  retrieved_chunks TEXT NOT NULL, -- JSON array of {chunk_id, content, source_url, score}
  answer_text TEXT NOT NULL,
  model_used TEXT NOT NULL,
  generation_time_ms INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Feedback on answers (thumbs up/down, optional comment)
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  query_log_id INTEGER REFERENCES query_log(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating IN (-1, 1)), -- -1 = thumbs down, 1 = thumbs up
  comment TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Tracks ingestion runs for audit
CREATE TABLE IF NOT EXISTS ingestion_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL, -- e.g. 'gitbook:space-id'
  pages_ingested INTEGER DEFAULT 0,
  chunks_created INTEGER DEFAULT 0,
  duration_ms INTEGER,
  status TEXT NOT NULL CHECK (status IN ('success', 'failed')),
  error_message TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Stores chunk metadata for deduplication and auditing
CREATE TABLE IF NOT EXISTS chunks (
  chunk_id TEXT PRIMARY KEY, -- SHA256 hash of source_url + chunk_index
  source_url TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  title TEXT,
  space_title TEXT,
  token_count INTEGER,
  indexed_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (chunk_id) REFERENCES query_log(id)
);

-- Unique constraint on source_url + chunk_index for idempotent upserts
CREATE UNIQUE INDEX IF NOT EXISTS idx_chunks_source ON chunks(source_url, chunk_index);

-- Index for fast feedback lookups by query
CREATE INDEX IF NOT EXISTS idx_feedback_query ON feedback(query_log_id);