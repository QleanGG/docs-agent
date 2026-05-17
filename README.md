# Docs Agent — Internal Knowledge Base Chatbot

> RAG-powered internal Q&A assistant for NetNut. Employees query product documentation via Slack and get accurate, cited answers backed by a local LLM.

## Overview

Docs Agent is a retrieval-augmented generation (RAG) system that indexes NetNut's GitBook documentation and lets any employee ask questions through Slack. It retrieves relevant chunks, generates a natural-language answer, and logs everything to SQLite for audit and feedback.

- **Slack-first** — employees use `/ask` in any channel (Socket Mode, no inbound firewall needed)
- **Local LLM** — fully self-hosted via Ollama (llama3.1 + mxbai-embed-large)
- **Vector search** — Qdrant for hybrid dense/sparse retrieval with temporal decay
- **Audit logging** — every query, answer, and feedback stored in SQLite

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 20+ (TypeScript, ESM) |
| HTTP API | Fastify |
| Slack adapter | @slack/bolt (Socket Mode) |
| RAG framework | LangChain.js v0.2+ |
| Embedding + LLM | Ollama (local, self-hosted) |
| Vector database | Qdrant (self-hosted) |
| Audit database | SQLite (better-sqlite3) |
| Deployment | Docker Compose |

### Models

| Model | Purpose | Size |
|---|---|---|
| `mxbai-embed-large` | Text embeddings (1536 dim) | ~700MB |
| `llama3.1` (or `llama3.2:3b`) | LLM for answer generation | ~4.8GB |

---

## Project Structure

```
docs-agent/
├── src/
│   ├── index.ts                    # Fastify entry point + REST endpoints
│   ├── config/
│   │   └── index.ts                # Zod-validated environment config
│   ├── adapters/
│   │   └── slack/
│   │       ├── app.ts              # Slack Bolt app (Socket Mode)
│   │       └── handlers.ts         # /ask command + feedback handlers
│   ├── core/
│   │   ├── ingestion/
│   │   │   ├── pipeline.ts         # Main orchestrator: GitBook → chunk → embed → upsert
│   │   │   ├── gitbook.ts          # GitBook API client (fetch spaces + pages)
│   │   │   ├── chunker.ts          # Markdown → token-aware chunks with overlap
│   │   │   ├── embedder.ts         # Ollama embedding client (batch embed)
│   │   │   └── qdrant.ts           # Qdrant collection management + upsert/delete
│   │   ├── search/
│   │   │   ├── hybrid.ts           # Dense + sparse RRF fusion search
│   │   │   └── temporal.ts         # Temporal decay scoring (half-life: 180 days)
│   │   └── generation/
│   │       ├── chain.ts            # Ollama LLM chain (builds prompt + calls API)
│   │       └── prompt.ts          # System prompt template + context formatting
│   ├── db/
│   │   ├── index.ts               # SQLite connection + prepared statements
│   │   └── schema.sql             # Audit tables schema
│   └── shared/
│       ├── logger.ts              # Pino logger (JSON, structured)
│       └── scrubber.ts            # Secrets redaction for log safety
├── scripts/
│   ├── ingest.ts                  # CLI entry point for ingestion (full/incremental)
│   └── setup-db.ts                # SQLite schema initialization
├── tests/
│   └── *.ts                       # Unit tests
├── private/                       # Not committed (see .gitignore)
│   ├── .env                       # Real secrets (Slack tokens, GitBook token, etc.)
│   ├── data/                      # SQLite database file (kb.sqlite)
│   ├── qdrant/                    # Qdrant storage (vector index persistence)
│   └── ollama/                    # Ollama model storage
├── Dockerfile                     # Multi-stage build: deps → build → runtime
├── docker-compose.yml             # App + Qdrant + Ollama services
├── .env.example                   # All env vars documented (local dev reference)
├── .gitignore
├── package.json
├── tsconfig.json
├── tsconfig.build.json
└── README.md
```

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Slack (Socket Mode)                          │
│              Employee: /ask What is the proxy API pricing?          │
└────────────────────────┬────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────┐
│                   Fastify API Server (:3000)                        │
│  ┌──────────────┐   ┌───────────────┐   ┌────────────────────┐   │
│  │ /api/answer  │   │  /api/search  │   │   /api/feedback    │   │
│  └──────────────┘   └───────────────┘   └────────────────────┘   │
└────────────────────────┬────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────────┐
│                     LangChain.js RAG Pipeline                       │
│                                                                     │
│  ┌─────────────────────────────┐    ┌──────────────────────────┐ │
│  │       INGESTION FLOW         │    │      QUERY FLOW           │ │
│  │                             │    │                           │ │
│  │  GitBook → chunk → embed    │    │  query embed → hybrid    │ │
│  │  → upsert Qdrant             │    │  search → generate        │ │
│  │                             │    │  (Ollama LLM) → answer    │ │
│  └─────────────────────────────┘    └──────────────────────────┘ │
└────────────────┬──────────────────────────┬──────────────────────┘
                 │                          │
     ┌───────────▼───────────┐   ┌────────▼────────┐
     │    Qdrant              │   │   Ollama          │
     │  (vector storage +     │   │  (embeddings +   │
     │   hybrid search)       │   │   LLM generation)│
     └────────────────────────┘   └─────────────────┘
                 │
     ┌───────────▼───────────┐
     │      SQLite           │
     │  (query_log,          │
     │   feedback,           │
     │   ingestion_runs,      │
     │   chunks metadata)     │
     └────────────────────────┘
```

---

## Features

### Ingestion Pipeline
- Fetches all pages from configured GitBook organization
- Chunks content with token-aware splitting (target: 500 tokens, 50-token overlap)
- Embeds chunks using `mxbai-embed-large` via Ollama
- Upserts to Qdrant vector index with full metadata payload
- Idempotent: re-ingestion deletes old chunks first (dedup by `source_url + chunk_index`)
- Supports full and incremental modes

### Query / Answer Flow
- Embeds user query with same model used for ingestion
- Hybrid search: dense vector similarity + RRF fusion
- Temporal decay: exponential decay based on document `last_updated` (default half-life: 180 days)
- Generates answer using Ollama LLM with formatted context chunks
- Returns answer + cited sources with scores

### Slack Integration
- Socket Mode — no inbound firewall holes, fully outbound WebSocket
- `/ask <question>` slash command
- Feedback command: `/feedback <query_log_id> <thumbs up|down> [comment]`
- Responses posted as ephemeral messages (only the user sees them)

### Audit & Feedback
- Every query logged to SQLite with retrieved chunks, answer, model, and timing
- Feedback collected via Slack command (`/feedback`) or REST API
- Ingestion runs tracked with page/chunk counts and status

### Search Algorithm
1. **Dense retrieval** — HNSW index in Qdrant, vector similarity (top_k initial: 20)
2. **Sparse retrieval** — BM25 via Qdrant sparse vector (fallback to dense if not enabled)
3. **RRF fusion** — Reciprocal Rank Fusion (k=60 damping) to combine rankings
4. **Temporal decay** — `score *= exp(-decay * age_in_days)` where `decay = ln(2) / half_life_days`
5. **Final ranking** — return top_k final (default 5) chunks to generation

---

## Prerequisites

- **Node.js** 20+ (or Docker for containerized setup)
- **Docker** + **Docker Compose** (for containerized setup)
- **Ollama** running locally or in Docker
- **Qdrant** running locally or in Docker
- **GitBook API token** (from GitBook workspace settings)
- **Slack app** with Socket Mode enabled + Bot Token

### Slack App Setup

1. Go to [api.slack.com/apps](https://api.slack.com/apps) → Create New App → From Scratch
2. Enable **Socket Mode** (app-level token needed)
3. Add these **Bot Scopes**:
   - `chat:write`
   - `commands`
   - `app_mentions:read`
4. Subscribe to **Bot Events**: `app_mention`
5. Register slash commands:
   - `/ask` — DM to your app's default channel
   - `/feedback` — same
6. Copy **Bot Token** (`xapp-...`) and **App Token** (`xapp-...`) → `private/.env`

---

## Environment Variables

Copy `.env.example` → `private/.env` and fill in:

```env
# === Ollama (required for both ingestion and querying) ===
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_EMBEDDING_MODEL=mxbai-embed-large
OLLAMA_LLM_MODEL=llama3.1

# === Qdrant (required for search to work) ===
QDRANT_HOST=localhost
QDRANT_PORT=6333
QDRANT_COLLECTION=docs_kb

# === GitBook (required for ingestion only) ===
GITBOOK_API_TOKEN=
GITBOOK_ORG=netnut

# === Search tuning ===
DENSE_WEIGHT=0.7
SPARSE_WEIGHT=0.3
HALF_LIFE_DAYS=180
RETRIEVAL_TOP_K_INITIAL=20
RETRIEVAL_TOP_K_FINAL=5
CHUNK_TARGET_TOKENS=500
CHUNK_OVERLAP_TOKENS=50

# === Logging ===
LOG_LEVEL=info
SQLITE_PATH=./data/kb.sqlite

# === Slack (Socket Mode — optional for HTTP-only testing) ===
SLACK_BOT_TOKEN=
SLACK_APP_TOKEN=
SLACK_ALLOWED_CHANNEL_ID=
```

> All secrets belong in `private/.env` — never committed. `private/` is in `.gitignore`.

---

## Local Setup (Docker Compose)

This is the recommended way to run everything.

```bash
# 1. Clone and enter the repo
git clone https://github.com/your-org/docs-agent.git
cd docs-agent

# 2. Create private directory structure
mkdir -p private/data private/qdrant private/ollama

# 3. Copy env and fill in real values
cp .env.example private/.env
nano private/.env

# 4. Pull Ollama models (do this once — takes a few minutes)
docker-compose run --rm ollama ollama pull mxbai-embed-large
docker-compose run --rm ollama ollama pull llama3.1

# 5. Build + start all services
docker-compose build
docker-compose up -d

# 6. Initialize SQLite schema
docker-compose exec app npm run db:setup

# 7. Run initial ingestion
docker-compose exec app npm run ingest -- --full

# 8. Watch logs
docker-compose logs -f app
```

### Verify It Works

```bash
# Health check
curl http://localhost:3000/health
# → {"status":"ok","timestamp":"..."}

# Test the full RAG pipeline
curl -X POST http://localhost:3000/api/answer \
  -H "Content-Type: application/json" \
  -d '{"query": "How does the proxy API pricing work?"}'

# Test search-only (no LLM generation)
curl -X POST http://localhost:3000/api/search \
  -H "Content-Type: application/json" \
  -d '{"query": "pricing", "topK": 3}'

# List indexed sources
curl http://localhost:3000/api/sources
```

---

## Local Setup (Without Docker)

If you want to run against existing Ollama + Qdrant on your host:

```bash
# Ensure services are running on host:
# - Ollama: http://localhost:11434
# - Qdrant: http://localhost:6333

npm install
npm run build
npm start
# Server starts on :3000
```

---

## Docker Services

### `app` — Fastify API + Slack adapter
- Port: `127.0.0.1:3000` (HTTP, internal only)
- Env vars from `private/.env`
- Depends on: `qdrant`, `ollama`

### `qdrant` — Vector database
- Ports: `127.0.0.1:6333` (gRPC), `127.0.0.1:6334` (REST)
- Storage: `./private/qdrant` (persisted)

### `ollama` — Local LLM runtime
- Port: `127.0.0.1:11435` (host access; internal uses `:11434`)
- Model storage: `./private/ollama` (persisted)
- Note: host Ollama on `:11434` won't conflict — Docker exposes on `:11435`

---

## API Reference

### `GET /health`
Health check. Returns `{ status: "ok", timestamp: "..." }`.

### `POST /api/answer`
Full RAG pipeline — embeds query, searches, generates answer.

**Request:**
```json
{ "query": "How does pricing work for the proxy API?" }
```

**Response:**
```json
{
  "answer": "NetNut's proxy API uses a volume-based pricing model...",
  "sources": [
    { "title": "API Reference", "url": "https://docs.netnut.io/api/reference", "score": 0.94 }
  ],
  "model_used": "llama3.1",
  "generation_time_ms": 3420
}
```

### `POST /api/search`
Vector search only — no LLM generation. Useful for debugging retrieval.

**Request:**
```json
{ "query": "pricing", "topK": 5 }
```

**Response:**
```json
{
  "results": [
    {
      "chunk_id": "abc123...",
      "title": "API Reference",
      "url": "https://docs.netnut.io/api/reference",
      "content": "NetNut uses a volume-based pricing model...",
      "score": 0.91,
      "updated_at": "2025-03-15T..."
    }
  ]
}
```

### `POST /api/feedback`
Submit feedback on a query. `rating` must be `1` (thumbs up) or `-1` (thumbs down).

**Request:**
```json
{ "query_log_id": 42, "rating": 1, "comment": "very helpful" }
```

**Response:** `{ "status": "ok" }`

### `GET /api/sources`
List all indexed sources (unique `source_url` + title pairs).

**Response:**
```json
{
  "sources": [
    { "url": "https://docs.netnut.io/api/reference", "title": "API Reference", "space_title": "API Docs", "updated_at": "2025-03-15T..." }
  ]
}
```

---

## SQLite Schema

Located in `src/db/schema.sql`. Tables:

| Table | Purpose |
|---|---|
| `query_log` | Every question asked — query text, retrieved chunks, answer, model, timing |
| `feedback` | User feedback (thumbs ±1) linked to `query_log.id` |
| `ingestion_runs` | Ingestion history — pages/chunks processed, status, errors |
| `chunks` | Chunk metadata for deduplication and auditing |

---

## Scripts

| Command | Description |
|---|---|
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run production build |
| `npm run dev` | Watch mode with `tsx` (auto-reload on changes) |
| `npm run ingest -- --full` | Full ingestion from GitBook (delete + re-insert all) |
| `npm run ingest -- --incremental` | Incremental: only pages changed since last run |
| `npm run db:setup` | Create SQLite tables from `schema.sql` |
| `npm run typecheck` | TypeScript type check (no emit) |

---

## Deployment

### Containerized (Docker Compose) — Recommended for self-hosted

```bash
# On your server
git clone https://github.com/your-org/docs-agent.git
cd docs-agent

mkdir -p private/data private/qdrant private/ollama
cp .env.example private/.env
# Fill in private/.env

# Pull models (one-time)
docker-compose run --rm ollama ollama pull mxbai-embed-large
docker-compose run --rm ollama ollama pull llama3.1

# Start
docker-compose up -d

# Initialize DB and ingest
docker-compose exec app npm run db:setup
docker-compose exec app npm run ingest -- --full
```

### Updating

```bash
git pull
docker-compose build
docker-compose up -d
docker-compose exec app npm run ingest -- --full  # Re-index after code update
```

---

## Monitoring

```bash
# Service status
docker-compose ps

# App logs
docker-compose logs -f app

# Qdrant logs
docker-compose logs -f qdrant

# Check Ollama models loaded
docker-compose exec ollama ollama list

# Query SQLite directly
docker-compose exec app sqlite3 data/kb.sqlite "SELECT * FROM query_log ORDER BY created_at DESC LIMIT 10;"
```

---

## Security

- **No inbound HTTP** — all Slack communication is outbound WebSocket (Socket Mode)
- **Internal network** — Docker services communicate on `internal` bridge network
- **Secrets in `.env`** — never committed; `private/` directory is gitignored
- **Log scrubber** — all outbound HTTP headers and request bodies are scanned for API keys/tokens and redacted before logging
- **Allowed channel** — Slack bot only responds in `SLACK_ALLOWED_CHANNEL_ID` (configurable)

---

## Known Limitations

- **BM25 sparse search** — falls back to dense-only until Qdrant sparse vector is configured
- **No conversation memory** — each `/ask` is stateless (MVP scope)
- **No RBAC** — any Slack user in the workspace can query (MVP scope)
- **Single GitBook org** — only one organization indexed per deployment

---

## Roadmap

- [ ] Enable Qdrant sparse vector (BM25) for hybrid retrieval
- [ ] Conversation memory (SQLite session store for multi-turn)
- [ ] Confluence ingestion (additional source)
- [ ] Multi-tenant support
- [ ] Golden-set validation script
- [ ] Metrics dashboard (query volume, latency, feedback rate)