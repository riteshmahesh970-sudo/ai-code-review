/**
 * Reproducible RAG evaluation fixtures. These documents describe the Auditflow
 * project itself so the retrieval evaluation is grounded in real project facts.
 */
export const RAG_DOCS: Array<{ path: string; content: string }> = [
  {
    path: "README.md",
    content: `# Auditflow

Auditflow is an AI-assisted code review platform built with React 19, TypeScript, Vite, Tailwind CSS and Convex.
It runs three specialist agents in parallel and a central synthesizer.

## Running a review

Paste a public GitHub repository URL in the dashboard. The repository loader selects up to 18 eligible source files,
sorted by file size. Coverage records eligible files, selected files, processed files, skipped files and truncated files.

## Coverage and verdicts

A review is partial when fewer eligible files were processed than exist in the repository tree.
A partial review is never reported as APPROVED. It receives the verdict INCOMPLETE_REVIEW instead.

## Limits

Review submissions are rate limited to 5 reviews per hour and 10 reviews per day by default.
The environment variables REVIEW_HOURLY_LIMIT and REVIEW_DAILY_LIMIT override these defaults.

## Local development

Install dependencies with bun install. Run bun run dev to start the Vite development server.
Use npx convex dev to connect a Convex deployment and generate the API types.
`,
  },
  {
    path: "docs/architecture.md",
    content: `# Architecture

## Review pipeline

The review pipeline has four recorded agent runs: Security_Auditor, Logic_Reasoner, Performance_Reviewer and Review_Synthesizer.
The three specialists run in parallel with Gemini structured outputs. The synthesizer merges their findings and removes duplicates.

## Evidence verification

After synthesis, every finding is checked against the loaded repository snapshot.
Zod validates the model output. A finding whose file path does not exist in the snapshot, or whose line number is outside the loaded file, is rejected.
Accepted findings store an evidence snippet taken from the actual source lines around the reported line number.

## Untrusted repository content

Repository content is treated as untrusted data. It is wrapped in untrusted_data tags and the system prompt tells the model not to follow instructions found in the code.

## External API reliability

GitHub and Gemini requests use fetchWithRetry with a hard timeout, bounded exponential backoff and retries on 408, 425, 429 and 5xx responses.
Authentication errors and other 4xx responses fail immediately.

## Database schema

The Convex schema stores reviews, findings, agentRuns, documents, documentChunks and assistantQueries.
Each review has a userId and is only readable by the user who created it. The documentChunks table has a vector index named by_embedding with 768 dimensions.
`,
  },
  {
    path: "docs/assistant.md",
    content: `# Documentation assistant

## Indexing

The assistant indexes README files, files under docs/ and architecture markdown files from a repository.
Markdown is chunked on headings and paragraphs with a maximum chunk size of 900 characters.
Each chunk is embedded with Gemini and stored in the documentChunks table.

## Retrieval and citations

Questions are embedded and searched with Convex vector search using cosine similarity. The default minimum score threshold is 0.25.
Answers must cite an exact sourcePath and chunkIndex from the retrieved chunks. Citations are verified against retrieved content before the answer is returned.

## Declining questions

If no chunk passes the relevance threshold, or the model cannot cite a retrieved chunk, the assistant declines to answer and states that the indexed documentation does not support the question.
The assistant does not use outside knowledge.

## Offline evaluation

The repository includes a reproducible retrieval evaluation set using a deterministic hashed lexical embedding.
The evaluation measures Hit@1, Hit@3 and mean reciprocal rank over the fixture questions.
`,
  },
];

export type RagEvalCase = {
  id: string;
  question: string;
  expectedSource: string;
  expectedTerms: string[];
};

export const RAG_EVAL_CASES: RagEvalCase[] = [
  {
    id: "q1-agents",
    question: "How many specialist agents run in parallel and what is the synthesizer called?",
    expectedSource: "README.md",
    expectedTerms: ["three specialist agents", "synthesizer"],
  },
  {
    id: "q2-file-limit",
    question: "What is the maximum number of eligible files selected for a review?",
    expectedSource: "README.md",
    expectedTerms: ["18"],
  },
  {
    id: "q3-partial-verdict",
    question: "What verdict does a partial review receive instead of approved?",
    expectedSource: "README.md",
    expectedTerms: ["INCOMPLETE_REVIEW"],
  },
  {
    id: "q4-rate-limit",
    question: "What are the default review rate limits per hour and per day?",
    expectedSource: "README.md",
    expectedTerms: ["5 reviews", "10 reviews"],
  },
  {
    id: "q5-too-many-files",
    question: "How can I override the default review rate limits with environment variables?",
    expectedSource: "README.md",
    expectedTerms: ["REVIEW_HOURLY_LIMIT", "REVIEW_DAILY_LIMIT"],
  },
  {
    id: "q6-agent-runs",
    question: "Which four agent runs are recorded in the review pipeline?",
    expectedSource: "docs/architecture.md",
    expectedTerms: ["Security_Auditor", "Review_Synthesizer"],
  },
  {
    id: "q7-evidence-check",
    question: "What happens to a finding whose line number is outside the loaded file?",
    expectedSource: "docs/architecture.md",
    expectedTerms: ["rejected", "line number"],
  },
  {
    id: "q8-untrusted",
    question: "How is repository content protected from prompt injection?",
    expectedSource: "docs/architecture.md",
    expectedTerms: ["untrusted_data", "untrusted"],
  },
  {
    id: "q9-retries",
    question: "Which HTTP status codes are retried by fetchWithRetry?",
    expectedSource: "docs/architecture.md",
    expectedTerms: ["408", "429", "5xx"],
  },
  {
    id: "q10-vector-index",
    question: "What is the name and dimension of the document chunk vector index?",
    expectedSource: "docs/architecture.md",
    expectedTerms: ["by_embedding", "768"],
  },
  {
    id: "q11-indexed-files",
    question: "Which documentation files does the assistant index from a repository?",
    expectedSource: "docs/assistant.md",
    expectedTerms: ["README", "architecture"],
  },
  {
    id: "q12-chunk-size",
    question: "What is the maximum markdown chunk size used when indexing documentation?",
    expectedSource: "docs/assistant.md",
    expectedTerms: ["900"],
  },
  {
    id: "q13-threshold",
    question: "What is the default minimum vector similarity score for the assistant?",
    expectedSource: "docs/assistant.md",
    expectedTerms: ["0.25"],
  },
  {
    id: "q14-decline",
    question: "When does the documentation assistant decline to answer a question?",
    expectedSource: "docs/assistant.md",
    expectedTerms: ["declines", "decline"],
  },
  {
    id: "q15-eval-metric",
    question: "Which metrics does the offline retrieval evaluation measure?",
    expectedSource: "docs/assistant.md",
    expectedTerms: ["Hit@1", "Hit@3", "mean reciprocal rank"],
  },
];

export type RagEvalCaseResult = {
  id: string;
  rank: number | null;
  reciprocalRank: number;
  hitAt1: boolean;
  hitAt3: boolean;
};

export type RagEvalSummary = {
  caseCount: number;
  hitAt1: number;
  hitAt3: number;
  mrr: number;
  results: RagEvalCaseResult[];
};
