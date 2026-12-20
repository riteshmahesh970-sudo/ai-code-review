/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/convex/_generated/api", async () => {
  const { apiTokens } = await import("../helpers/fakeConvex");
  return { api: apiTokens };
});

import * as aiReview from "../../src/convex/aiReview";
import * as documents from "../../src/convex/documents";
import { actionHandlers } from "../helpers/actionRuntime";
import {
  createActionCtx,
  createFakeDb,
  createFakeVectorSearch,
  createMutationCtx,
  createSerialQueue,
  type Handler,
} from "../helpers/fakeConvex";

const savedEnv = { ...process.env };

function handlerOf(fn: unknown): Handler {
  return (fn as { _handler: Handler })._handler;
}

const runReview = handlerOf(aiReview.run);
const ingestFromRepo = handlerOf(documents.ingestFromRepo);
const ask = handlerOf(documents.ask);
const reserveAssistantQuery = actionHandlers["documents:reserveAssistantQuery"];

const userId = "user_1";
const reviewFinding = {
  findingId: "F1",
  severity: "HIGH",
  filePath: "src/app.ts",
  lineNumber: 1,
  category: "SECURITY",
  description: "eval() is called on untrusted input.",
  suggestedFix: "Remove eval() and parse the input with a safe parser.",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function geminiTextResponse(payload: unknown) {
  return jsonResponse({
    candidates: [
      { content: { parts: [{ text: JSON.stringify(payload) }] } },
    ],
    usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 7 },
  });
}

function embeddingResponse(count: number) {
  return jsonResponse({
    embeddings: Array.from({ length: count }, () => ({
      values: new Array(768).fill(0.01),
    })),
  });
}

function githubTreeResponse(paths: string[]) {
  return jsonResponse({
    truncated: false,
    tree: paths.map((path) => ({ path, type: "blob", size: 64 })),
  });
}

beforeEach(() => {
  process.env.GEMINI_API_KEY = "test-gemini-key";
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of Object.keys(process.env)) {
    if (!(key in savedEnv)) delete process.env[key];
  }
  Object.assign(process.env, savedEnv);
});

describe("mocked Gemini review pipeline integration", () => {
  it("runs the full review with mocked GitHub and Gemini responses", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://api.github.com/repos/acme/demo") {
        return jsonResponse({ default_branch: "main" });
      }
      if (url.includes("/git/trees/main")) {
        return githubTreeResponse(["src/app.ts"]);
      }
      if (url === "https://raw.githubusercontent.com/acme/demo/main/src/app.ts") {
        return new Response("const value = eval(input);\nexport default value;\n", {
          status: 200,
        });
      }
      if (url.endsWith(":generateContent")) {
        const body = JSON.parse(String(init?.body));
        const system = String(body.systemInstruction?.parts?.[0]?.text ?? "");
        if (system.includes("Review_Synthesizer")) {
          return geminiTextResponse({
            findings: [reviewFinding],
            confidenceScore: 0.82,
            summary: "One high-severity input handling issue found.",
          });
        }
        return geminiTextResponse([reviewFinding]);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const db = createFakeDb();
    const ctx = createActionCtx({ db, userId, handlers: actionHandlers });
    const reviewId = await runReview(ctx, { repoUrl: "https://github.com/acme/demo" });

    const review = db.tables.reviews.find((row) => row._id === reviewId)!;
    expect(review.status).toBe("completed");
    expect(review.reviewSummary).toMatchObject({
      status: "CHANGES_REQUESTED",
      confidenceScore: 0.82,
    });
    expect(review.coverage).toMatchObject({ processedFiles: 1, partial: false });
    expect(review.executionMetadata.tokensConsumed).toBeGreaterThan(0);

    const findings = db.tables.findings ?? [];
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      filePath: "src/app.ts",
      lineNumber: 1,
      severity: "HIGH",
    });
    expect(findings[0].evidence.verified).toBe(true);
    expect(findings[0].evidence.lineStart).toBe(1);
    expect(findings[0].evidence.lineEnd).toBeGreaterThanOrEqual(
      findings[0].evidence.lineStart,
    );
    expect(findings[0].evidence.snippet).toContain("eval(input)");
    expect(findings[0].sourceAgents.length).toBeGreaterThan(0);

    const runs = db.tables.agentRuns ?? [];
    expect(runs).toHaveLength(4);
    expect(runs.every((run) => run.status === "completed")).toBe(true);

    const geminiCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes("generativelanguage.googleapis.com"),
    );
    expect(geminiCalls).toHaveLength(4);
    for (const call of geminiCalls) {
      const headers = (call[1] as RequestInit).headers as Record<string, string>;
      expect(headers["x-goog-api-key"]).toBe("test-gemini-key");
    }
  });

  it("stores a sanitized failure when Gemini rejects the key", async () => {
    process.env.GEMINI_API_KEY = "super-secret-gemini-key";
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://api.github.com/repos/acme/demo") {
        return jsonResponse({ default_branch: "main" });
      }
      if (url.includes("/git/trees/main")) {
        return githubTreeResponse(["src/app.ts"]);
      }
      if (url.startsWith("https://raw.githubusercontent.com/")) {
        return new Response("const value = 1;\n", { status: 200 });
      }
      if (url.endsWith(":generateContent")) {
        return jsonResponse(
          { error: `API key super-secret-gemini-key is invalid` },
          401,
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const db = createFakeDb();
    const ctx = createActionCtx({ db, userId, handlers: actionHandlers });
    await expect(
      runReview(ctx, { repoUrl: "https://github.com/acme/demo" }),
    ).rejects.toThrow(/All specialist agents failed/);

    const review = db.tables.reviews[0];
    expect(review.status).toBe("failed");
    expect(review.errorMessage).toContain("All specialist agents failed");
    expect(review.errorMessage).not.toContain("super-secret-gemini-key");
  });
});

describe("mocked RAG documentation assistant integration", () => {
  function seedDocuments() {
    const selectedDocId = "doc_a";
    const otherDocId = "doc_b";
    const db = createFakeDb({
      documents: [
        {
          _id: selectedDocId,
          userId,
          repoUrl: "https://github.com/acme/a",
          title: "acme/a",
          status: "ready",
          sourcePaths: ["README.md"],
          chunkCount: 1,
          createdAt: 100,
        },
        {
          _id: otherDocId,
          userId,
          repoUrl: "https://github.com/acme/b",
          title: "acme/b",
          status: "ready",
          sourcePaths: ["README.md"],
          chunkCount: 25,
          createdAt: 200,
        },
      ],
      documentChunks: [
        {
          _id: "chunk_a",
          documentId: selectedDocId,
          userId,
          chunkIndex: 0,
          sourcePath: "README.md",
          heading: "Overview",
          content: "Auditflow evaluates input with a safe parser.",
          embedding: [],
          createdAt: 100,
        },
        ...Array.from({ length: 25 }, (_, index) => ({
          _id: `chunk_b_${index}`,
          documentId: otherDocId,
          userId,
          chunkIndex: index,
          sourcePath: "README.md",
          heading: "Billing",
          content: "Unrelated other repository documentation about billing and invoices.",
          embedding: [],
          createdAt: 100,
        })),
      ],
    });
    const scores: Record<string, number> = {
      chunk_a: 0.4,
      ...Array.from({ length: 25 }, (_, index) => ({
        [`chunk_b_${index}`]: 0.99,
      })).reduce((acc, item) => ({ ...acc, ...item }), {}),
    };
    return { db, selectedDocId, otherDocId, scores };
  }

  it("scopes vector search to the selected document before top-k and verifies citations", async () => {
    const { db, selectedDocId, scores } = seedDocuments();
    let reservationObservedBeforeFetch = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith(":batchEmbedContents")) {
        const body = JSON.parse(String(init?.body));
        reservationObservedBeforeFetch =
          (db.tables.assistantQueries ?? []).length === 1 &&
          db.tables.assistantQueries[0].answered === false;
        return embeddingResponse(body.requests.length);
      }
      if (url.endsWith(":generateContent")) {
        return geminiTextResponse({
          answered: true,
          answer: "Auditflow evaluates input with a safe parser.",
          citations: [
            {
              sourcePath: "README.md",
              chunkIndex: 0,
              quote: "evaluates input with a safe parser",
            },
          ],
          confidence: 0.9,
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const vectorSearch = vi.fn(createFakeVectorSearch(db, scores));
    const ctx = createActionCtx({
      db,
      userId,
      handlers: actionHandlers,
      vectorSearch,
    });

    const result = await ask(ctx, {
      question: "How does Auditflow evaluate input?",
      documentId: selectedDocId,
    });

    expect(result.answered).toBe(true);
    expect(result.documentId).toBe(selectedDocId);
    expect(result.citations).toEqual([
      {
        sourcePath: "README.md",
        chunkIndex: 0,
        quote: "evaluates input with a safe parser",
      },
    ]);
    expect(
      result.sources?.every(
        (source: { sourcePath: string }) => source.sourcePath === "README.md",
      ),
    ).toBe(true);

    // The vector search itself must be scoped to the selected document, so the
    // top-k limit is applied only inside that document.
    expect(vectorSearch).toHaveBeenCalledTimes(1);
    const [table, , searchQuery] = vectorSearch.mock.calls[0] as [
      string,
      string,
      any,
    ];
    expect(table).toBe("documentChunks");
    expect(searchQuery.limit).toBe(20);
    const filterExpression = searchQuery.filter({
      eq: (field: string, value: unknown) => ({ field, value }),
      or: (...exprs: unknown[]) => ({ exprs }),
    });
    expect(filterExpression).toEqual({
      field: "documentId",
      value: selectedDocId,
    });

    expect(reservationObservedBeforeFetch).toBe(true);
    expect(db.tables.assistantQueries).toHaveLength(1);
    expect(db.tables.assistantQueries[0]).toMatchObject({
      userId,
      documentId: selectedDocId,
      answered: true,
    });
  });

  it("reserves assistant rate-limit slots atomically for concurrent calls", async () => {
    process.env.ASSISTANT_HOURLY_LIMIT = "1";
    const db = createFakeDb();
    const ctx = createMutationCtx(db, userId);
    const queue = createSerialQueue();

    // Each queued task models one serialized Convex mutation transaction.
    const results = await Promise.allSettled([
      queue(() => reserveAssistantQuery(ctx, {})),
      queue(() => reserveAssistantQuery(ctx, {})),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    const rejected = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    )!;
    expect(String(rejected.reason)).toMatch(/Usage limit reached/);
    expect(db.tables.assistantQueries).toHaveLength(1);
  });

  it("blocks ask before external work when the hourly limit is reached", async () => {
    process.env.ASSISTANT_HOURLY_LIMIT = "1";
    const { db, selectedDocId } = seedDocuments();
    db.tables.assistantQueries = [
      {
        _id: "query_existing",
        userId,
        documentId: selectedDocId,
        answered: true,
        createdAt: Date.now(),
      },
    ];
    const fetchMock = vi.fn(async () => {
      throw new Error("External fetch must not run when the limit is reached.");
    });
    vi.stubGlobal("fetch", fetchMock);
    const ctx = createActionCtx({
      db,
      userId,
      handlers: actionHandlers,
      vectorSearch: createFakeVectorSearch(db),
    });

    await expect(
      ask(ctx, { question: "How does Auditflow work?", documentId: selectedDocId }),
    ).rejects.toThrow(/Usage limit reached/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.tables.assistantQueries).toHaveLength(1);
  });

  it("ingests documentation with mocked GitHub and Gemini embedding responses", async () => {
    const readme = [
      "# Auditflow",
      "",
      "Auditflow reviews repositories and reports verified findings.",
      "",
      "## Setup",
      "",
      "Run bun install and bun run dev to start the application locally.",
    ].join("\n");
    let reservationObservedBeforeFetch = false;
    let firstFetch = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (firstFetch) {
        firstFetch = false;
        reservationObservedBeforeFetch =
          (db.tables.documents ?? []).length === 1 &&
          db.tables.documents[0].status === "processing";
      }
      if (url === "https://api.github.com/repos/acme/demo") {
        return jsonResponse({ default_branch: "main" });
      }
      if (url.includes("/git/trees/main")) {
        return githubTreeResponse(["README.md"]);
      }
      if (url === "https://raw.githubusercontent.com/acme/demo/main/README.md") {
        return new Response(readme, { status: 200 });
      }
      if (url.endsWith(":batchEmbedContents")) {
        const body = JSON.parse(String(init?.body));
        return embeddingResponse(body.requests.length);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const db = createFakeDb();
    const ctx = createActionCtx({ db, userId, handlers: actionHandlers });

    const result = await ingestFromRepo(ctx, {
      repoUrl: "https://github.com/acme/demo",
    });

    expect(result.chunkCount).toBeGreaterThan(0);
    expect(result.sourcePaths).toEqual(["README.md"]);
    expect(reservationObservedBeforeFetch).toBe(true);
    const document = db.tables.documents.find((row) => row._id === result.documentId)!;
    expect(document.status).toBe("ready");
    expect(document.chunkCount).toBe(result.chunkCount);
    const chunks = db.tables.documentChunks ?? [];
    expect(chunks).toHaveLength(result.chunkCount);
    expect(chunks.every((chunk) => chunk.embedding.length === 768)).toBe(true);
  });

  it("rejects ingest at the limit before any GitHub or Gemini request", async () => {
    process.env.INGEST_HOURLY_LIMIT = "1";
    const db = createFakeDb({
      documents: [
        {
          _id: "doc_existing",
          userId,
          repoUrl: "https://github.com/acme/old",
          title: "acme/old",
          status: "ready",
          sourcePaths: [],
          chunkCount: 0,
          createdAt: Date.now(),
        },
      ],
    });
    const fetchMock = vi.fn(async () => {
      throw new Error("External fetch must not run when the limit is reached.");
    });
    vi.stubGlobal("fetch", fetchMock);
    const ctx = createActionCtx({ db, userId, handlers: actionHandlers });

    await expect(
      ingestFromRepo(ctx, { repoUrl: "https://github.com/acme/demo" }),
    ).rejects.toThrow(/Usage limit reached for documentation indexing per hour/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.tables.documents).toHaveLength(1);

    // Also verify atomic concurrency at the mutation boundary.
    process.env.INGEST_HOURLY_LIMIT = "1";
    const emptyDb = createFakeDb();
    const mutationCtx = createMutationCtx(emptyDb, userId);
    const queue = createSerialQueue();
    const createDocument = actionHandlers["documents:createDocument"];
    const outcomes = await Promise.allSettled([
      queue(() => createDocument(mutationCtx, { repoUrl: "https://github.com/acme/one" })),
      queue(() => createDocument(mutationCtx, { repoUrl: "https://github.com/acme/two" })),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(emptyDb.tables.documents).toHaveLength(1);
  });
});
