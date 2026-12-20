# Auditflow — AI-Powered Code Review Platform

Auditflow is a full-stack AI code review application built with React 19, TypeScript, Vite, Tailwind CSS 4, and Convex. It runs parallel specialist review agents over a sampled GitHub repository snapshot, verifies every reported finding against the real source lines, reports review coverage honestly, and includes a retrieval-augmented documentation assistant with source citations.

> Findings are AI-assisted and must be verified by a developer. Auditflow never executes repository code.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Problem Statement](#problem-statement)
- [Working Features](#working-features)
- [Live Demo](#live-demo)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Multi-Agent Review Workflow](#multi-agent-review-workflow)
- [RAG Documentation Assistant](#rag-documentation-assistant)
- [Database Architecture](#database-architecture)
- [Project Structure](#project-structure)
- [Installation](#installation)
- [Environment Configuration](#environment-configuration)
- [API Documentation](#api-documentation)
- [Testing Instructions](#testing-instructions)
- [Actual Benchmark Results](#actual-benchmark-results)
- [Docker and Deployment](#docker-and-deployment)
- [Known Limitations](#known-limitations)
- [Future Improvements](#future-improvements)

---

## Project Overview

A developer pastes a public GitHub repository URL. Auditflow:

1. Creates a review record immediately, so the review ID exists before processing finishes.
2. Loads the repository tree and samples up to 18 eligible source files (smallest first) with explicit skip/truncation tracking.
3. Runs three specialist agents in parallel (`Security_Auditor`, `Logic_Reasoner`, `Performance_Reviewer`) using Gemini structured output.
4. Runs a central `Review_Synthesizer` agent to merge and deduplicate findings.
5. Validates all model output with Zod, drops findings whose file path or line number does not exist in the loaded snapshot, attaches a real evidence snippet, and deduplicates again deterministically.
6. Records real-time agent status, duration, token usage and coverage in Convex.
7. Shows a coverage-aware verdict. A partial sample is **never** shown as `APPROVED`; it receives `INCOMPLETE_REVIEW`.

A second feature, the **documentation assistant**, indexes README and architecture markdown files from a repository, chunks and embeds them, retrieves relevant chunks with Convex vector search, and answers questions with verified citations. It declines when the documentation does not support an answer.

## Problem Statement

Single-prompt AI code review has three recurring problems:

- **Unreliable output:** models invent files, line numbers, and findings that do not exist.
- **Misleading coverage:** tools claim to review "the whole repository" when they only processed a sample.
- **No audit trail:** users cannot see which agents ran, how long they took, what they cost, or which evidence supports a finding.

Auditflow addresses these with deterministic validation after generation, explicit coverage accounting, a persisted evidence snippet per finding, real-time execution records, and a documentation assistant that refuses to answer without retrieved, verifiable sources.

## Working Features

- Multi-agent review pipeline with 4 recorded agent runs (3 parallel specialists + 1 synthesizer).
- Gemini structured JSON output validated with Zod (`src/convex/lib/schemas.ts`).
- Deterministic evidence verification against the loaded snapshot (`src/convex/lib/evidence.ts`).
- Duplicate and near-duplicate finding removal with agent attribution and highest-severity merging.
- Accurate coverage reporting: eligible, selected, processed, skipped and truncated files plus limitations (`src/convex/lib/coverage.ts`).
- Coverage-aware verdicts: `APPROVED`, `CHANGES_REQUESTED`, `CRITICAL_BLOCKER`, `INCOMPLETE_REVIEW`.
- Real-time review dashboard with pending / processing / completed / failed agent states, duration and token counts.
- Estimated API cost is displayed **only** when the operator configures verified per-token prices in environment variables.
- Rate limits with atomic per-user reservations inside Convex mutations before external work, usage limits, duplicate submission prevention, request timeouts, retries with exponential backoff, and sanitized error messages.
- User-level access control: every review, finding, agent run, document and chunk query checks the signed-in owner.
- RAG documentation assistant: markdown chunking, Gemini embeddings, Convex vector search, citation verification, decline behavior, per-user isolation.
- Professional dashboard UI: sidebar navigation, responsive desktop/mobile layout, light/dark themes, review history with search/filter/sort, review detail, findings grouped by severity and category with search/filter/sort, review comparison, agent execution timeline, documentation assistant.
- Exportable JSON reports and print-ready PDF reports (via the browser print dialog; no paid PDF dependency).
- Automated tests (Vitest + Testing Library), reproducible RAG evaluation set, and a reproducible 24-case pipeline benchmark.
- Dockerfile, `.dockerignore`, `.env.example`, GitHub Actions CI workflow.

## Live Demo

No public deployment is configured in this repository branch. After deploying (see [Docker and Deployment](#docker-and-deployment)), add the URL here. Nothing in this README claims a live deployment that does not exist.

## Technology Stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Frontend | React 19, TypeScript, Vite 7 | SPA and build tooling |
| Styling | Tailwind CSS 4, Radix UI, lucide-react | UI primitives, icons, themes |
| Routing | React Router 7 | `/`, `/auth`, `/dashboard` |
| State/data | Convex React client | Reactive queries, mutations, actions |
| Auth | `@convex-dev/auth` (email OTP + anonymous) | Authentication |
| Backend | Convex functions (queries, mutations, actions) | Persistence, pipeline orchestration, vector search |
| AI | Gemini API (`generateContent`, `batchEmbedContents`) | Review agents and embeddings |
| Validation | Zod 4 | Model and input validation |
| Repo access | GitHub REST API + raw content | File tree and source loading |
| Tests | Vitest, jsdom, Testing Library, jest-dom | Unit, component, eval and benchmark tests |
| Serving | Vite build, nginx (Docker), existing Hono/Deno `main.ts` | Static hosting compatibility |

## System Architecture

```mermaid
flowchart LR
  subgraph Client["React 19 + Vite"]
    UI[Dashboard UI]
    Sidebar[Sidebar navigation]
    Export[JSON / PDF export]
  end

  subgraph Convex["Convex backend"]
    Auth[Convex Auth]
    Reviews[(reviews / findings / agentRuns)]
    Docs[(documents / documentChunks / assistantQueries)]
    RunReview[aiReview.run action]
    RAG[documents.ingestFromRepo / ask]
    Vec[Vector search by_embedding 768d]
  end

  subgraph External["External APIs"]
    GitHub[GitHub REST API]
    Gemini[Gemini generateContent]
    Embed[Gemini embeddings]
  end

  UI -->|queries/mutations/actions| Convex
  UI --> Auth
  Reviews --> UI
  Docs --> UI
  RunReview --> GitHub
  RunReview --> Gemini
  RunReview --> Reviews
  RAG --> GitHub
  RAG --> Embed
  RAG --> Vec
  RAG --> Gemini
  Vec --> Docs
  Export --> UI
```

### Request flow for a review

```mermaid
sequenceDiagram
  participant U as User (Dashboard)
  participant M as reviews.create mutation
  participant A as aiReview.run action
  participant G as GitHub API
  participant GM as Gemini API
  participant DB as Convex DB

  U->>M: repoUrl
  M->>DB: validate URL, duplicate check, rate limit, insert pending review
  M-->>U: reviewId (available immediately)
  U->>A: run({ reviewId })
  A->>DB: Claim pending review in one mutation
  break Review already claimed
    A-->>U: Return existing reviewId and stop
  end
  A->>DB: Create 4 pending agent runs
  A->>G: repo metadata + tree + up to 18 raw files
  A->>DB: compute coverage, snapshot
  A->>DB: status=reasoning
  par Parallel specialists
    A->>GM: Security_Auditor (structured output)
    A->>GM: Logic_Reasoner (structured output)
    A->>GM: Performance_Reviewer (structured output)
  end
  A->>DB: update each agentRun status/duration/tokens
  A->>DB: status=auditing
  A->>GM: Review_Synthesizer (structured output)
  A->>A: Zod validation, evidence verification, dedupe, verdict
  A->>DB: addFindings, complete review with coverage + metadata
  DB-->>U: reactive report update
```

## Multi-Agent Review Workflow

1. **Input validation** — `repoUrl` must be `https://github.com/owner/repository` (no credentials, no extra path segments).
2. **Duplicate and rate-limit checks** — Auditflow reuses the active review for the same user and repository. A single Convex mutation verifies ownership and changes a pending review to analyzing. Only the caller that claims it starts external requests. Review timestamps determine the hourly and daily limits.
3. **Repository loading** — GitHub tree is fetched with timeout/retries. Eligible files are blobs with supported source extensions, excluding `node_modules`, `dist`, `build`, `coverage`, lockfiles and minified files. Up to 18 files (smallest first) are downloaded in parallel. Raw files over 150,000 bytes are rejected from `Content-Length` or while streaming, before the body is buffered; content over 8,000 characters is truncated; context over 90,000 characters is skipped with an explicit reason.
4. **Untrusted content** — prompt builders remove embedded boundary tags and enclose snapshots, specialist findings and retrieved documentation in separate `<untrusted_data>` blocks. The system prompt tells the model to treat those blocks as evidence. This reduces prompt injection risk but cannot guarantee model behavior. Verification still uses the original source text.
5. **Specialist agents** — `Security_Auditor`, `Logic_Reasoner`, `Performance_Reviewer` run with `Promise.all` and Gemini structured output. Each call has a 60s timeout, transport retries and one validation retry.
6. **Synthesis** — `Review_Synthesizer` merges specialist findings. If synthesis fails, the review does not crash: verified specialist findings are merged deterministically and the failure is recorded.
7. **Deterministic post-processing** — Zod validation, snapshot file/line verification, evidence snippet extraction, duplicate/near-duplicate merging, severity ordering, cap of 50 findings.
8. **Verdict** — `CRITICAL` → `CRITICAL_BLOCKER`; `HIGH` or `MEDIUM` → `CHANGES_REQUESTED`; otherwise partial coverage → `INCOMPLETE_REVIEW`; otherwise `APPROVED`. Empty repositories complete as `INCOMPLETE_REVIEW` with no findings.
9. **Persistence** — findings, coverage, agent runs, token usage and execution time are stored. Cost is stored only when pricing env vars are configured.

See [`src/convex/aiReview.ts`](src/convex/aiReview.ts) and [`src/convex/lib/`](src/convex/lib).

## RAG Documentation Assistant

```mermaid
flowchart TD
  A[Repository URL] --> B[Fetch tree, select README / docs / architecture markdown]
  B --> C[Chunk markdown by headings and paragraphs, max 900 chars]
  C --> D[Gemini batchEmbedContents, 768 dimensions]
  D --> E[(documentChunks with vector index by_embedding)]
  Q[Natural-language question] --> QE[Gemini query embedding]
  QE --> VS[Convex vectorSearch filtered by documentId]
  E --> VS
  VS --> R[Top chunks above RAG_MIN_SCORE]
  R --> LLM[Gemini structured answer]
  LLM --> V{Citations verified against retrieved chunks?}
  V -->|yes| ANS[Answer with source paths and chunk indexes]
  V -->|no, or model declines, or no chunks| DEC[Decline with reason]
```

- Chunking is markdown-aware: headings create section boundaries, paragraphs are packed up to 900 characters, oversized paragraphs split with 120-character overlap.
- Only README, `docs/**` markdown/text and architecture/design/contributing markdown files are ingested (max 10 files, 60,000 chars per file, 160 chunks).
- Auditflow sends up to 100 chunks per Gemini embedding request. It validates all batches in input order before storing any vectors.
- Live retrieval uses Gemini embeddings stored in a 768-dimension Convex vector index. The vector search filter is scoped to the selected `documentId`, so the top-k limit applies only inside that document. Ownership is checked before the search (the target document must belong to the signed-in user), and `getChunks` re-checks `userId` when loading results.
- Every citation must match a retrieved `sourcePath` + `chunkIndex`. A non-empty quote must appear in the chunk. Invalid citations are dropped; if no valid citation remains, the assistant declines.
- Offline reproducibility: `bun run eval` measures retrieval on a 15-question evaluation set using a deterministic hashed lexical embedding. This measures chunking + ranking quality, not Gemini embedding quality.

## Database Architecture

```mermaid
erDiagram
  users ||--o{ reviews : "userId (auth subject)"
  reviews ||--o{ findings : "reviewId"
  reviews ||--o{ agentRuns : "reviewId"
  users ||--o{ documents : "userId"
  documents ||--o{ documentChunks : "documentId"
  users ||--o{ assistantQueries : "userId"

  reviews {
    Id _id
    string userId
    string repoUrl
    string status
    object coverage
    object reviewSummary
    object executionMetadata
    object deterministicMetrics
    string errorMessage
    number createdAt
    number startedAt
    number completedAt
  }
  findings {
    Id _id
    Id reviewId
    string findingId
    string severity
    string category
    string filePath
    number lineNumber
    string description
    string suggestedFix
    object evidence
    array sourceAgents
  }
  agentRuns {
    Id _id
    Id reviewId
    string agent
    string role
    string status
    number durationMs
    number tokens
    number findingsCount
    string error
    number order
  }
  documents {
    Id _id
    string userId
    string repoUrl
    string title
    string status
    array sourcePaths
    number chunkCount
    string embeddingModel
  }
  documentChunks {
    Id _id
    Id documentId
    string userId
    number chunkIndex
    string sourcePath
    string heading
    string content
    array embedding
  }
  assistantQueries {
    Id _id
    string userId
    Id documentId
    boolean answered
    number createdAt
  }
```

Indexes:

- `reviews`: `by_user`, `by_user_created`, `by_created`
- `findings`: `by_review`, `by_severity`
- `agentRuns`: `by_review`, `by_review_agent`
- `documents`: `by_user`, `by_user_created`
- `documentChunks`: `by_document`, `by_user`, vector index `by_embedding` (768 dims, filter fields `userId`, `documentId`)
- `assistantQueries`: `by_user_created`

Schema fields added in v2 are optional or additive, so existing review and finding records remain readable. `src/convex/_generated` is committed so offline builds and CI work without a Convex deployment; `npx convex dev` can regenerate it.

## Project Structure

```text
.
├── src/
│   ├── convex/
│   │   ├── _generated/          # committed Convex types/API for offline builds
│   │   ├── aiReview.ts          # review orchestration action
│   │   ├── documents.ts         # RAG ingest + ask actions and queries
│   │   ├── reviews.ts           # review CRUD, agent runs, access checks
│   │   ├── schema.ts            # Convex schema and indexes
│   │   ├── auth.ts, auth.config.ts, auth/emailOtp.ts
│   │   └── lib/
│   │       ├── access.ts        # ownership predicate
│   │       ├── coverage.ts      # file selection and coverage math
│   │       ├── email.ts         # env-only OTP email delivery
│   │       ├── evidence.ts      # snapshot + evidence verification
│   │       ├── findings.ts      # dedupe, verdicts, normalization
│   │       ├── http.ts          # timeout + exponential backoff fetch
│   │       ├── limits.ts        # rate limits, duplicate guard
│   │       ├── pricing.ts       # verified-pricing-only cost estimates
│   │       ├── prompts.ts       # untrusted-data prompting
│   │       ├── rag.ts           # chunking, embeddings helpers, citations
│   │       ├── repository.ts    # GitHub loading and snapshot assembly
│   │       ├── sanitize.ts      # error redaction
│   │       └── schemas.ts       # Zod schemas and URL validation
│   ├── components/dashboard/    # Sidebar, CoverageCard, AgentTimeline, FindingsPanel, ReviewReport, ReviewList, CompareView, AssistantView
│   ├── components/HeroDemo.tsx  # illustrative landing examples
│   ├── eval/                    # reproducible benchmark + RAG evaluation logic
│   ├── lib/                     # reviewFormat helpers, JSON/PDF export
│   ├── pages/                   # Landing, Dashboard, Auth, NotFound
│   └── main.tsx
├── tests/
│   ├── unit/                    # schemas, coverage, findings, http, limits, rag, email, benchmark
│   ├── integration/             # mocked GitHub + Gemini action pipelines
│   ├── helpers/                 # fake Convex DB/action ctx for integration tests
│   ├── components/              # HeroDemo + dashboard components
│   └── fixtures/                # RAG docs/eval set, 24 benchmark cases
├── scripts/
│   ├── eval.ts                  # writes docs/rag-eval-results.json
│   └── benchmark.ts             # writes docs/benchmark-results.json
├── docs/                        # measured results JSON
├── docker/nginx.conf
├── Dockerfile, .dockerignore, .env.example
├── .github/workflows/ci.yml
└── vitest.config.ts, tsconfig.test.json
```

## Installation

Prerequisites: Node.js 20+ (24 tested), Bun 1.x, a Convex deployment, and a Gemini API key.

```bash
# 1. Install dependencies from the lockfile
bun install --frozen-lockfile

# 2. Configure environment
cp .env.example .env.local
# Set VITE_CONVEX_URL (and CONVEX_DEPLOYMENT if using the CLI)

# 3. Connect Convex (opens browser login; generates src/convex/_generated if needed)
npx convex dev

# 4. Set server-side Convex environment variables in the Convex dashboard
#    (GEMINI_API_KEY at minimum, see below), then start the frontend
bun run dev
```

Useful scripts:

| Command | What it does |
| --- | --- |
| `bun run dev` | Start the Vite dev server |
| `bun run build` | Type-check (`tsc -b`) and build production assets |
| `bun run lint` | Run ESLint |
| `bun run typecheck` | Type-check app and tests/scripts |
| `bun run test` | Run all Vitest suites |
| `bun run eval` | Run the RAG retrieval evaluation and write `docs/rag-eval-results.json` |
| `bun run benchmark` | Run the 24-case deterministic pipeline benchmark and write `docs/benchmark-results.json` |
| `bun run check` | lint + typecheck + test + build |

## Environment Configuration

Frontend variables (`.env.local`, exposed to browser):

| Variable | Required | Description |
| --- | --- | --- |
| `VITE_CONVEX_URL` | Yes | Public Convex deployment URL |

Server-side variables — set in the **Convex deployment environment**, never as `VITE_*`:

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes | Gemini key for review agents, synthesis, and embeddings |
| `GEMINI_MODEL` | No | Review model (default `gemini-3.6-flash`) |
| `GEMINI_EMBEDDING_MODEL` | No | Embedding model, 768 dims (default `gemini-embedding-001`) |
| `GITHUB_TOKEN` | No | Higher GitHub rate limits (public repos work without it) |
| `GEMINI_INPUT_PRICE_PER_MILLION_USD` / `GEMINI_OUTPUT_PRICE_PER_MILLION_USD` | No | Enable estimated cost display only when both are verified prices |
| `GEMINI_PRICING_SOURCE` | No | Label shown with the cost estimate |
| `REVIEW_HOURLY_LIMIT` / `REVIEW_DAILY_LIMIT` | No | Defaults `5` / `10` |
| `ASSISTANT_HOURLY_LIMIT` / `INGEST_HOURLY_LIMIT` | No | Defaults `20` / `5` |
| `RAG_MIN_SCORE` | No | Retrieval threshold, default `0.25` |
| `EMAIL_API_KEY` | Yes (for email OTP sign-in) | Key for the OTP email endpoint; no fallback key exists |

No credentials are hardcoded for Gemini, GitHub, or email delivery. Email sign-in fails with a clear error if `EMAIL_API_KEY` is missing in the Convex environment.

## API Documentation

Convex functions live in `src/convex/`. Clients use `api.<module>.<function>` for public functions. Only backend code can call `internal.<module>.<function>`.

### `aiReview` (action)

| Function | Args | Returns | Notes |
| --- | --- | --- | --- |
| `run` | `{ reviewId?: Id<"reviews">, repoUrl?: string }` | `Id<"reviews">` | Creates a review if only `repoUrl` is given; idempotent for non-pending reviews; streams `agentRuns` updates |

### `reviews`

| Function | Type | Args | Notes |
| --- | --- | --- | --- |
| `create` | mutation | `{ repoUrl }` | Validates URL, returns active duplicate if present, applies rate limits, inserts `pending` review, returns ID |
| `claimPending` | internal mutation | `{ reviewId }` | Claims an owned pending review and returns its URL and start time, or returns `null` if already claimed |
| `updateStatus` | internal mutation | `{ reviewId, status }` | Updates processing progress to `reasoning` or `auditing` |
| `complete` | mutation | `{ reviewId, executionMetadata, reviewSummary, deterministicMetrics, coverage? }` | Stores final verdict, coverage, metadata |
| `fail` | mutation | `{ reviewId, errorMessage }` | Stores a sanitized error message |
| `addFinding` / `addFindings` | mutation | finding(s) with optional `evidence`, `sourceAgents`, `confidence` | Ownership-checked |
| `createAgentRuns` | mutation | `{ reviewId, agents: [{ agent, role, order }] }` | Creates pending timeline rows (idempotent) |
| `updateAgentRun` | mutation | `{ reviewId, agent, status, ...timings/tokens/error }` | Real-time execution updates |
| `listByUser` | query | `{}` | Current user's reviews, newest first |
| `get` | query | `{ reviewId }` | Owned review with findings and ordered agent runs, or `null` |

### `documents`

| Function | Type | Args | Notes |
| --- | --- | --- | --- |
| `ingestFromRepo` | action | `{ repoUrl }` | Fetches documentation, chunks, embeds, stores chunks in batches, writes status |
| `ask` | action | `{ question, documentId? }` | Embeds question, vector search, verified citations, decline when unsupported |
| `createDocument` | mutation | `{ repoUrl }` | Atomically checks the hourly ingest limit and reserves a pending document |
| `reserveAssistantQuery` | mutation | `{ documentId? }` | Atomically checks the hourly assistant limit and reserves a query slot before external work |
| `markAssistantQueryAnswered`, `updateDocumentStatus`, `storeChunks` | mutation | — | Ownership-checked persistence helpers |
| `listDocuments`, `getChunks` | query | — | Owner-scoped reads used by UI and assistant |

## Testing Instructions

```bash
bun run test           # unit, component and integration tests
bun run typecheck      # app + tests/scripts
bun run lint           # ESLint (0 errors)
bun run build          # production build
bun run eval           # RAG retrieval evaluation
bun run benchmark      # 24-case pipeline benchmark
```

Coverage of the automated suite:

- **API/model response validation & invalid inputs** — `tests/unit/schemas.test.ts`
- **File coverage calculations & empty repositories** — `tests/unit/coverage.test.ts`
- **Agent response parsing, duplicate findings, invalid AI citations (missing file/line), evidence checks** — `tests/unit/findings.test.ts`
- **External API failures, timeouts, retries with backoff, error redaction** — `tests/unit/http.test.ts`
- **Rate limits, duplicate submissions, verified pricing, access predicates** — `tests/unit/limits.test.ts`
- **RAG chunking, retrieval accuracy, citations, decline logic, prompt-injection fencing** — `tests/unit/rag.test.ts`
- **24-case benchmark assertions, formatting, comparison, JSON/PDF export HTML safety** — `tests/unit/benchmark.test.ts`
- **Email OTP configuration and error redaction** — `tests/unit/email.test.ts`
- **Mocked GitHub API integration** — `tests/integration/github.test.ts` (tree/raw loading, auth headers, error mapping, size limits before buffering)
- **Mocked Gemini + action pipeline integration** — `tests/integration/gemini.test.ts` (concurrent review starts, ownership, sanitized prompts and failures, scoped vector search, rate limits, embedding order and failed batches)
- **Frontend components** — `tests/components/HeroDemo.test.tsx`, `tests/components/components.test.tsx`

Mocked integration tests exercise the real Convex action/mutation handlers with an in-memory fake database and mocked `fetch` responses for GitHub and Gemini. Live Convex deployment behavior (real auth, real network calls, real vector index) is not tested automatically because it requires credentials.

## Actual Benchmark Results

Both evaluations were run locally with `bun run eval` and `bun run benchmark`. Raw JSON is stored in [`docs/rag-eval-results.json`](docs/rag-eval-results.json) and [`docs/benchmark-results.json`](docs/benchmark-results.json).

### RAG retrieval evaluation (15 questions)

Method: deterministic hashed lexical embeddings (256 dims) over markdown chunks with max 900 chars and 120-char overlap. A case is relevant when the retrieved chunk comes from the expected source file and contains at least one expected term. This measures chunking + ranking with a reproducible offline embedding, not Gemini embedding quality.

| Metric | Measured |
| --- | --- |
| Cases | 15 |
| Hit@1 | **86.7%** (13/15) |
| Hit@3 | **93.3%** (14/15) |
| MRR | **0.913** |

Misses: `q9-retries` ranked 2, `q10-vector-index` ranked 5.

### Deterministic review pipeline benchmark (24 cases)

Method: 24 synthetic fixtures — 6 each for ordinary logic, maintainability, documentation and performance. Each fixture injects one ground-truth finding plus a duplicate from a second agent, a hallucinated file finding, an out-of-range line finding, and an invalid-schema finding. All raw findings pass through `verifyAndNormalizeFindings` (Zod validation, snapshot verification, evidence extraction, deduplication). This measures the deterministic validation pipeline, **not** language-model accuracy.

| Metric | Measured |
| --- | --- |
| Cases | 24 |
| True findings retained | 24/24 (100%) |
| Precision / Recall / F1 on retained findings | 100% / 100% / 100% |
| Duplicates removed | 24/24 (100%) |
| Unsupported findings rejected (hallucinated file + out-of-range line) | 48/48 (100%) |
| Invalid schema rejected | 24/24 |
| Evidence snippets verified and matching real source line | 24/24 |

Per category (logic, maintainability, documentation, performance): each had 6 cases, 6 retained true findings, 12 rejected unsupported findings, 6 duplicates removed.

No generative model evaluation (finding accuracy on real repositories) was measured here because it requires live `GEMINI_API_KEY` access and cannot be reproduced deterministically offline.

## Docker and Deployment

### Frontend container

```bash
docker build --build-arg VITE_CONVEX_URL=https://your-deployment.convex.cloud -t auditflow .
docker run --rm -p 8080:80 auditflow
```

The image builds with Bun and serves `dist/` with nginx (SPA fallback). Convex functions are deployed separately.

### Convex backend

```bash
npx convex deploy --yes
```

Set server-side environment variables (`GEMINI_API_KEY`, etc.) in the Convex dashboard for the production deployment. The existing Hono/Deno entry point (`main.ts`) is preserved for hosting environments that serve `dist/` that way.

### GitHub Actions

`.github/workflows/ci.yml` runs lint, typecheck, tests, RAG evaluation, pipeline benchmark, and the production build on pushes and pull requests. It does not deploy and needs no secrets.

## Known Limitations

- **Sampled review:** a maximum of 18 eligible files is reviewed per run; the smallest files are chosen first. Coverage is reported explicitly and partial reviews are never approved.
- **Truncation:** files over 8,000 characters are truncated; the total snapshot is capped at 90,000 characters.
- **Static analysis only:** Auditflow reads code as text. It does not compile, run tests, execute code, or measure real cyclomatic complexity or test coverage (`cyclomaticComplexityDelta` is stored as `0` and test coverage is not measured).
- **Empty repositories:** complete with `INCOMPLETE_REVIEW` and no findings, not as approved.
- **Model dependence:** result quality depends on the configured Gemini model and prompt behavior; deterministic checks can reject findings but cannot prove absence of bugs.
- **RAG live path requires Gemini embeddings:** the offline evaluation uses lexical hashed embeddings. Live ingestion/ask requires `GEMINI_API_KEY`; embedding model must return 768-dimensional vectors.
- **RAG indexing scope:** only README, `docs/`, and architecture/design/contributing markdown files (max 10 files, 160 chunks).
- **PDF export:** uses a print-ready HTML window and the browser's Save as PDF dialog, not a server-side PDF renderer.
- **Cost display:** hidden unless an operator provides verified prices; no vendor prices are hardcoded.
- **Email OTP configuration:** email sign-in requires `EMAIL_API_KEY` in the Convex environment; there is no built-in fallback key, so sign-in fails with a clear error until the variable is set.
- **No live deployment/demo URL** is included in this branch.
- **No live end-to-end test** against a deployed Convex backend, real Gemini API, or real GitHub API in CI; those paths require credentials and are covered by mocked integration tests instead.
- **Convex generated files:** `src/convex/_generated` is committed to allow offline type-check/build. Running `npx convex dev`/`deploy` regenerates it for your deployment.

## Future Improvements

- Chunked/streaming review over larger repositories with incremental per-file results.
- Optional repository diff mode (pull request files only) with stronger coverage guarantees.
- Reranking layer for RAG retrieval and evaluation against Gemini embeddings.
- Persist citation-level document snippets and support multi-document comparison in the assistant.
- Add a real PDF renderer or server-side export if print-to-PDF is insufficient.
- Integration tests against an ephemeral Convex deployment with real database transactions and vector search.
- Token-budget aware file selection that prioritizes changed or high-risk files.
