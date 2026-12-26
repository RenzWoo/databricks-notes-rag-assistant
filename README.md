# Databricks Notes RAG Assistant

[![CI](https://github.com/RenzWoo/databricks-notes-rag-assistant/actions/workflows/ci.yml/badge.svg)](https://github.com/RenzWoo/databricks-notes-rag-assistant/actions/workflows/ci.yml)

A full-stack knowledge workspace built with Databricks AppKit. Capture Markdown notes, organize them with tags, priorities, wiki links, and timers, then ask questions through a streaming assistant that retrieves answers from your own notes.

## Highlights

- **Notes workspace**: create, edit, search, and filter Markdown notes with live preview, tags, priorities, and debounced auto-save.
- **Wiki links and backlinks**: typing `[[Note Title]]` connects notes through a normalized link graph stored in Postgres.
- **Time tracking**: start and stop timers per note, with a database constraint that allows only one active timer per note.
- **Grounded, streaming assistant**: a Vercel AI SDK UI-message stream answers questions from semantically retrieved note chunks and displays clickable sources for every answer.
- **Persistent conversations**: chats and messages are stored in Lakebase, with sidebar history, resume, and delete flows.
- **Live semantic index**: creating or editing a note refreshes its embeddings; missing embeddings are backfilled in the background at startup.

## Architecture

```mermaid
flowchart LR
    B["Browser<br/>React + TypeScript"] -->|"REST + streaming UI messages"| S["Databricks AppKit server<br/>Express"]
    S -->|"notes, tags, chat history, vectors"| DB[("Lakebase Postgres<br/>+ pgvector")]
    S -->|"embeddings"| E["databricks-gte-large-en"]
    S -->|"chat completions"| L["databricks-qwen3-next-80b-a3b-instruct"]
    DB -->|"top-5 cosine matches"| S
```

The app is a single Databricks App:

- The **server** is an Express application started through `@databricks/appkit`. It owns the API, schema bootstrapping, embedding generation, retrieval, chat streaming, and persistence.
- The **client** is a React single-page application built with Vite and Tailwind CSS. In development it is served through the AppKit Vite middleware; in production it is bundled into `client/dist`.
- **Lakebase Postgres** stores transactional data in `app.*` and conversation data in `chat.*`. The `vector` extension stores 1024-dimensional embeddings and powers cosine-similarity retrieval.

## Tech stack

| Layer    | Tools                                                                                                        |
| -------- | ------------------------------------------------------------------------------------------------------------ |
| Frontend | React 19, React Router 7, TypeScript, Tailwind CSS v4, AppKit UI, Streamdown, React Markdown                 |
| Backend  | Node.js 22+, Express via Databricks AppKit, Vercel AI SDK, `@ai-sdk/openai`, Zod                             |
| Data     | Lakebase Postgres, pgvector, parameterized queries with `pg` transactions                                    |
| Models   | `databricks-qwen3-next-80b-a3b-instruct` for chat, `databricks-gte-large-en` for 1024-dimensional embeddings |
| Quality  | ESLint, Prettier, Vitest, TypeScript project references, GitHub Actions                                      |

## Getting started

### Prerequisites

- Node.js 22+ and npm
- A Databricks workspace with the Databricks CLI authenticated
- A Lakebase Postgres project with pgvector available
- Access to the two Foundation Model serving endpoints listed above
- Permission to create schemas/tables in the target Lakebase database

### Local setup

```bash
git clone https://github.com/RenzWoo/databricks-notes-rag-assistant.git
cd databricks-notes-rag-assistant
npm install
cp .env.example .env
```

Fill in `.env` with your workspace and Lakebase connection details, then replace the placeholder values in `databricks.yml`:

- `workspace.host` with your workspace URL
- `postgres_project`, `postgres_branch`, and `postgres_database` with your Lakebase resource names

Authenticate the CLI if needed:

```bash
databricks auth login --host https://your-workspace.cloud.databricks.com --profile your_profile
```

Start the development server:

```bash
npm run dev
```

The server listens on the port configured by `DATABRICKS_APP_PORT` (default `8000`). On startup it creates the `app` and `chat` schemas and tables as needed, installs pgvector if possible, resolves the vector extension schema, and triggers a background embedding backfill when notes are not indexed yet.

### Environment variables

| Variable                                      | Purpose                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------- |
| `DATABRICKS_HOST`                             | Workspace URL used for API connections                                        |
| `DATABRICKS_CONFIG_PROFILE`                   | Databricks CLI profile for local authentication                               |
| `DATABRICKS_ENDPOINT`                         | Chat serving endpoint name (default `databricks-qwen3-next-80b-a3b-instruct`) |
| `DATABRICKS_EMBEDDING_ENDPOINT`               | Embedding serving endpoint name (default `databricks-gte-large-en`)           |
| `DATABRICKS_WORKSPACE_ID`                     | Optional workspace ID used during type generation                             |
| `LAKEBASE_ENDPOINT`                           | Lakebase endpoint resource path used by the AppKit Lakebase plugin            |
| `PGDATABASE`, `PGHOST`, `PGPORT`, `PGSSLMODE` | Postgres connection details for Lakebase                                      |
| `DATABRICKS_APP_PORT`                         | Local server port                                                             |
| `DATABRICKS_APP_NAME`                         | Local AppKit app name                                                         |

## Available scripts

| Script               | Description                                                |
| -------------------- | ---------------------------------------------------------- |
| `npm run dev`        | Generate endpoint types and run the server with hot reload |
| `npm run build`      | Build the server and client for production                 |
| `npm start`          | Run the production server from `dist/server.js`            |
| `npm run typecheck`  | Type-check server and client projects                      |
| `npm run lint`       | Run ESLint across the repository                           |
| `npm test`           | Run the Vitest suite once                                  |
| `npm run format`     | Check formatting with Prettier                             |
| `npm run format:fix` | Apply Prettier formatting                                  |

## How retrieval-augmented generation works

1. A saved note is split into paragraph-aware chunks of up to 1,000 characters. Oversized paragraphs are split at the same limit, and short adjacent paragraphs are merged when they fit.
2. Each chunk is embedded with `databricks-gte-large-en` and stored in `app.note_embeddings` as a 1024-dimensional pgvector column. Rewrites replace a note's chunks atomically.
3. When a question arrives at `POST /api/chat`, the question is embedded with the same endpoint. The five nearest chunks by pgvector cosine distance (`<=>`) are selected, joined to their source notes, and returned with note titles and similarity scores.
4. Retrieved chunks are formatted as numbered sources and passed to `databricks-qwen3-next-80b-a3b-instruct` with instructions to answer from the provided notes and cite source numbers.
5. The AI SDK streams text and source metadata to the browser as UI message chunks. Completed answers and their sources are persisted in `chat.messages` and restored when a conversation is reopened.

If pgvector is unavailable or the application role lacks access to its schema, the notes experience still works and the server reports the RAG availability issue in logs instead of failing startup.

## API overview

| Area          | Endpoints                                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Notes         | `GET /api/notes`, `POST /api/notes`, `GET /api/notes/:id`, `PATCH /api/notes/:id`, `DELETE /api/notes/:id`                  |
| Tags          | `GET /api/tags`, `POST /api/tags`, `POST /api/notes/:id/tags`, `DELETE /api/notes/:id/tags/:tagId`                          |
| Timers        | `POST /api/notes/:id/timer/start`, `POST /api/notes/:id/timer/stop`                                                         |
| RAG           | `POST /api/rag/reindex`                                                                                                     |
| Assistant     | `POST /api/chat` (streaming UI message response)                                                                            |
| Conversations | `GET /api/chats`, `POST /api/chats`, `GET /api/chats/:id/messages`, `POST /api/chats/:id/messages`, `DELETE /api/chats/:id` |

User identity comes from the `x-forwarded-email` header injected by Databricks Apps. For local development the server falls back to `local-dev-user`; when the app is deployed and `DATABRICKS_CLIENT_ID` is present, a missing identity header is rejected with `401`.

### Data model

- `app.notes` stores note content, priority (`low`, `medium`, `high`), and timestamps. Titles are unique case-insensitively.
- `app.tags` and `app.note_tags` provide a normalized many-to-many tag relationship.
- `app.note_links` stores the directed wiki-link graph and is rebuilt transactionally on note changes.
- `app.time_entries` records timer intervals and enforces one running timer per note with a partial unique index.
- `app.note_embeddings` stores chunk text, zero-based chunk index, and the pgvector embedding.
- `chat.chats` and `chat.messages` store conversations, including serialized RAG sources for assistant messages.

## Testing and quality

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Vitest covers chunking, wiki-link extraction/resolution, client formatting, and Markdown helpers. The GitHub Actions workflow runs type-checking, linting, tests, and production builds for both server and client.

## Deployment to Databricks Apps

1. Update `databricks.yml` with your workspace host, Lakebase project/branch/database resource names, and serving endpoint names. The committed values are placeholders.
2. Ensure the app service principal can connect to Lakebase and query both serving endpoints. The bundle grants `CAN_CONNECT_AND_CREATE` on Lakebase and `CAN_QUERY` on the two endpoints.
3. Build and deploy:

```bash
npm run build
databricks bundle validate
databricks bundle deploy
databricks bundle run app
```

The bundle starts the app automatically after deployment. If database bootstrapping logs a permission error, confirm the app service principal owns the `app` and `chat` schemas or has `CREATE` privileges on the database. If pgvector is not installed, install it as a database role that can run `CREATE EXTENSION vector SCHEMA public;`.

Runtime configuration in `app.yaml` maps the bundle resources to environment variables, enables production static serving, and disables remote serving endpoint lookup.

## Project structure

```text
.
├── client/                 # React SPA, Vite config, Tailwind styles, UI components
│   ├── public/
│   └── src/
│       ├── components/
│       ├── lib/            # Formatting, markdown, chat helpers
│       └── pages/          # Notes list, note editor, assistant
├── server/
│   ├── lib/                # Schema, RAG store/indexer, chunking, auth, transactions
│   └── routes/             # Express routes for notes, tags, timers, RAG, chat
├── shared/                 # Code shared between client and server + tests
├── app.yaml                # Databricks Apps runtime environment
├── databricks.yml          # Bundle, Lakebase, and serving endpoint resources
├── package.json
└── vitest.config.ts
```

## Security notes

- `.env` and generated endpoint types are ignored by git; `.env.example` contains only placeholders.
- `databricks.yml` ships with placeholder workspace and Lakebase resource names. Do not commit tokens, client secrets, or real environment files.
- All SQL uses positional parameters, note mutations run in transactions, and note embeddings are rebuilt atomically with note content.
- In production, rely on Databricks Apps identity headers rather than the local development identity fallback.

## License

MIT. See [LICENSE](LICENSE).
