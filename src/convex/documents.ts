import { v } from "convex/values";
import { action, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { assertOwnership } from "./lib/access";
import { fetchWithRetry, readJsonSafely } from "./lib/http";
import { evaluateHourlyLimit, readLimitsFromEnv } from "./lib/limits";
import {
  buildRagContextSources,
  buildDeclineResult,
  chunkMarkdown,
  EMBEDDING_DIMENSIONS,
  isDocumentationPath,
  RAG_DEFAULT_MIN_SCORE,
  verifyCitations,
  type DocChunk,
} from "./lib/rag";
import { buildRagSystemPrompt, buildRagUserPrompt } from "./lib/prompts";
import { fetchRawFile, fetchRepositoryTree, type RepositoryTree } from "./lib/repository";
import {
  normalizeRepoUrl,
  questionSchema,
  validateRagAnswer,
  type RagAnswer,
} from "./lib/schemas";
import { sanitizeErrorMessage } from "./lib/sanitize";

const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001";
const DEFAULT_CHAT_MODEL = "gemini-3.6-flash";
const HOUR_MS = 60 * 60 * 1000;
const MAX_DOC_FILES = 10;
const MAX_DOC_CHARS = 60_000;
const MAX_CHUNKS = 160;
const EMBEDDING_BATCH_SIZE = 100;
const CHUNK_STORE_BATCH = 20;

type AskActionResult = {
  answered: boolean;
  answer: string;
  citations: Array<{ sourcePath: string; chunkIndex: number; quote: string }>;
  declineReason?: string;
  confidence?: number;
  sources?: Array<{ sourcePath: string; chunkIndex: number; heading: string }>;
  documentId?: Id<"documents">;
};

type ChunkResult = {
  _id: Id<"documentChunks">;
  documentId: Id<"documents">;
  sourcePath: string;
  chunkIndex: number;
  heading: string;
  content: string;
};

const RAG_GEMINI_SCHEMA = {
  type: "object",
  properties: {
    answered: { type: "boolean" },
    answer: { type: "string" },
    citations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sourcePath: { type: "string" },
          chunkIndex: { type: "integer" },
          quote: { type: "string" },
        },
        required: ["sourcePath", "chunkIndex", "quote"],
      },
    },
    confidence: { type: "number" },
  },
  required: ["answered", "answer", "citations"],
};

async function requireIdentity(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  return identity;
}

async function requireOwnedDocument(ctx: QueryCtx | MutationCtx, documentId: Id<"documents">) {
  const identity = await requireIdentity(ctx);
  const document = await ctx.db.get(documentId);
  if (!document) throw new Error("Document not found");
  assertOwnership(identity.subject, document.userId, "Document not found");
  return document;
}

type EmbeddingOptions = { apiKey: string; model: string };

// Gemini accepts at most 100 inputs per batch. Preserve chunk order and
// validate every batch before the caller starts writing vectors to Convex.
async function embedTexts(texts: string[], options: EmbeddingOptions): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(start, start + EMBEDDING_BATCH_SIZE);
    const embeddings = await embedBatch(batch, options);
    vectors.push(...embeddings);
  }
  return vectors;
}

async function embedBatch(texts: string[], options: EmbeddingOptions): Promise<number[][]> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    options.model,
  )}:batchEmbedContents`;
  const response = await fetchWithRetry(
    url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": options.apiKey,
      },
      body: JSON.stringify({
        requests: texts.map((text) => ({
          model: `models/${options.model}`,
          content: { parts: [{ text }] },
          outputDimensionality: EMBEDDING_DIMENSIONS,
        })),
      }),
    },
    { timeoutMs: 30_000, retries: 2, baseDelayMs: 700, maxDelayMs: 5_000 },
  );
  const payload = await readJsonSafely<{ embeddings?: Array<{ values?: number[] }> }>(response);
  const embeddings = payload.embeddings ?? [];
  if (embeddings.length !== texts.length) {
    throw new Error("Embedding service returned an unexpected number of vectors.");
  }
  return embeddings.map((embedding) => {
    const values = embedding.values;
    if (
      !Array.isArray(values) ||
      values.length !== EMBEDDING_DIMENSIONS ||
      values.some((value) => typeof value !== "number" || !Number.isFinite(value))
    ) {
      throw new Error(
        `Embedding service returned an invalid vector. Expected ${EMBEDDING_DIMENSIONS} dimensions.`,
      );
    }
    return values;
  });
}

async function callRagModel(options: {
  apiKey: string;
  model: string;
  question: string;
  sourcesBlock: string;
}): Promise<RagAnswer> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    options.model,
  )}:generateContent`;
  const response = await fetchWithRetry(
    url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": options.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildRagSystemPrompt() }] },
        contents: [
          {
            role: "user",
            parts: [{ text: buildRagUserPrompt(options.question, options.sourcesBlock) }],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: RAG_GEMINI_SCHEMA,
          temperature: 0.1,
        },
      }),
    },
    { timeoutMs: 45_000, retries: 2, baseDelayMs: 800, maxDelayMs: 5_000 },
  );
  const payload = await readJsonSafely<{
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  }>(response);
  const text =
    payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Assistant response was not valid JSON.");
  }
  const validated = validateRagAnswer(parsed);
  if (!validated.ok) {
    throw new Error(`Assistant response failed validation: ${validated.error}`);
  }
  return validated.value;
}

export const createDocument = mutation({
  args: { repoUrl: v.string() },
  handler: async (ctx, args): Promise<Id<"documents">> => {
    const identity = await requireIdentity(ctx);
    const repoUrl = normalizeRepoUrl(args.repoUrl);
    const now = Date.now();
    // Rate-limit check and reservation happen in one mutation transaction so
    // concurrent ingest requests cannot both pass the same check.
    const recent = await ctx.db
      .query("documents")
      .withIndex("by_user_created", (q) =>
        q.eq("userId", identity.subject).gte("createdAt", now - HOUR_MS),
      )
      .collect();
    const limits = readLimitsFromEnv(process.env);
    const rate = evaluateHourlyLimit(
      recent.map((doc) => doc.createdAt),
      now,
      limits.ingestPerHour,
      "documentation indexing per hour",
    );
    if (!rate.allowed) throw new Error(rate.reason);
    return await ctx.db.insert("documents", {
      userId: identity.subject,
      repoUrl,
      title: repoUrl.replace("https://github.com/", ""),
      status: "pending",
      sourcePaths: [],
      chunkCount: 0,
      createdAt: now,
    });
  },
});

export const updateDocumentStatus = mutation({
  args: {
    documentId: v.id("documents"),
    status: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("ready"),
      v.literal("failed"),
    ),
    chunkCount: v.optional(v.number()),
    sourcePaths: v.optional(v.array(v.string())),
    embeddingModel: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireOwnedDocument(ctx, args.documentId);
    const patch: Record<string, unknown> = { status: args.status };
    if (args.chunkCount !== undefined) patch.chunkCount = args.chunkCount;
    if (args.sourcePaths !== undefined) patch.sourcePaths = args.sourcePaths;
    if (args.embeddingModel !== undefined) patch.embeddingModel = args.embeddingModel;
    if (args.errorMessage !== undefined) patch.errorMessage = sanitizeErrorMessage(args.errorMessage);
    if (args.status === "ready") patch.indexedAt = Date.now();
    await ctx.db.patch(args.documentId, patch);
  },
});

export const storeChunks = mutation({
  args: {
    documentId: v.id("documents"),
    chunks: v.array(
      v.object({
        chunkIndex: v.number(),
        sourcePath: v.string(),
        heading: v.string(),
        content: v.string(),
        embedding: v.array(v.number()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const document = await requireOwnedDocument(ctx, args.documentId);
    const now = Date.now();
    for (const chunk of args.chunks) {
      await ctx.db.insert("documentChunks", {
        documentId: args.documentId,
        userId: document.userId,
        chunkIndex: chunk.chunkIndex,
        sourcePath: chunk.sourcePath,
        heading: chunk.heading,
        content: chunk.content,
        embedding: chunk.embedding,
        createdAt: now,
      });
    }
  },
});

/**
 * Atomically checks the hourly assistant limit and reserves a slot before any
 * external work starts. Convex mutations are serializable, so concurrent calls
 * cannot both observe a free slot.
 */
export const reserveAssistantQuery = mutation({
  args: { documentId: v.optional(v.id("documents")) },
  handler: async (ctx, args): Promise<Id<"assistantQueries">> => {
    const identity = await requireIdentity(ctx);
    if (args.documentId) {
      const document = await ctx.db.get(args.documentId);
      if (!document || document.userId !== identity.subject) {
        throw new Error("Document not found");
      }
    }
    const now = Date.now();
    const recent = await ctx.db
      .query("assistantQueries")
      .withIndex("by_user_created", (q) =>
        q.eq("userId", identity.subject).gte("createdAt", now - HOUR_MS),
      )
      .collect();
    const limits = readLimitsFromEnv(process.env);
    const rate = evaluateHourlyLimit(
      recent.map((row) => row.createdAt),
      now,
      limits.assistantQueriesPerHour,
      "assistant questions per hour",
    );
    if (!rate.allowed) throw new Error(rate.reason);
    return await ctx.db.insert("assistantQueries", {
      userId: identity.subject,
      documentId: args.documentId,
      answered: false,
      createdAt: now,
    });
  },
});

export const markAssistantQueryAnswered = mutation({
  args: { queryId: v.id("assistantQueries"), answered: v.boolean() },
  handler: async (ctx, args) => {
    const identity = await requireIdentity(ctx);
    const query = await ctx.db.get(args.queryId);
    if (!query) throw new Error("Assistant query not found.");
    assertOwnership(identity.subject, query.userId, "Assistant query not found.");
    await ctx.db.patch(args.queryId, { answered: args.answered });
  },
});

export const listDocuments = query({
  args: {},
  handler: async (ctx): Promise<Doc<"documents">[]> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    return await ctx.db
      .query("documents")
      .withIndex("by_user_created", (q) => q.eq("userId", identity.subject))
      .order("desc")
      .collect();
  },
});

export const getChunks = query({
  args: { ids: v.array(v.id("documentChunks")) },
  handler: async (ctx, args): Promise<ChunkResult[]> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const results: ChunkResult[] = [];
    for (const id of args.ids) {
      const chunk = await ctx.db.get(id);
      if (chunk && chunk.userId === identity.subject) {
        results.push({
          _id: chunk._id,
          documentId: chunk.documentId,
          sourcePath: chunk.sourcePath,
          chunkIndex: chunk.chunkIndex,
          heading: chunk.heading,
          content: chunk.content,
        });
      }
    }
    return results;
  },
});

export const ingestFromRepo = action({
  args: { repoUrl: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ documentId: Id<"documents">; chunkCount: number; sourcePaths: string[] }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const repoUrl = normalizeRepoUrl(args.repoUrl);
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("Missing GEMINI_API_KEY in Convex environment variables.");
    // createDocument checks the hourly limit and reserves the slot atomically
    // inside one mutation, before GitHub or Gemini requests start.
    const documentId: Id<"documents"> = await ctx.runMutation(api.documents.createDocument, {
      repoUrl,
    });

    try {
      const embeddingModel =
        process.env.GEMINI_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL;

      await ctx.runMutation(api.documents.updateDocumentStatus, {
        documentId,
        status: "processing",
      });

      const repository: RepositoryTree = await fetchRepositoryTree(repoUrl);
      const docFiles = repository.tree
        .filter((entry) => entry.type === "blob" && isDocumentationPath(entry.path))
        .sort((a, b) => {
          // README first, then architecture docs, then other docs.
          const weight = (path: string) => {
            const lower = path.toLowerCase();
            if (lower.includes("readme")) return 0;
            if (lower.includes("architect")) return 1;
            return 2;
          };
          return weight(a.path) - weight(b.path) || a.path.localeCompare(b.path);
        })
        .slice(0, MAX_DOC_FILES);

      if (docFiles.length === 0) {
        throw new Error(
          "No README, docs/ or architecture markdown files were found in this repository.",
        );
      }

      const fetchedDocs = await Promise.all(
        docFiles.map(async (file) => {
          try {
            const text = await fetchRawFile(repository, file.path);
            return { path: file.path, content: text.slice(0, MAX_DOC_CHARS) };
          } catch {
            return null;
          }
        }),
      );
      const files = fetchedDocs.filter(
        (item): item is { path: string; content: string } => item !== null && item.content.trim().length > 0,
      );
      if (files.length === 0) {
        throw new Error("Documentation files could not be downloaded from GitHub.");
      }

      const chunks: DocChunk[] = files
        .flatMap((file) => chunkMarkdown(file.content, { sourcePath: file.path }))
        .slice(0, MAX_CHUNKS);
      if (chunks.length === 0) {
        throw new Error("Documentation files did not contain usable text.");
      }

      const embeddings = await embedTexts(
        chunks.map((chunk) => `${chunk.heading}\n\n${chunk.content}`),
        { apiKey, model: embeddingModel },
      );

      for (let start = 0; start < chunks.length; start += CHUNK_STORE_BATCH) {
        const batch = chunks.slice(start, start + CHUNK_STORE_BATCH);
        await ctx.runMutation(api.documents.storeChunks, {
          documentId,
          chunks: batch.map((chunk, offset) => ({
            chunkIndex: chunk.chunkIndex,
            sourcePath: chunk.sourcePath,
            heading: chunk.heading,
            content: chunk.content,
            embedding: embeddings[start + offset],
          })),
        });
      }

      const sourcePaths: string[] = files.map((file) => file.path);
      await ctx.runMutation(api.documents.updateDocumentStatus, {
        documentId,
        status: "ready",
        chunkCount: chunks.length,
        sourcePaths,
        embeddingModel,
      });

      return { documentId, chunkCount: chunks.length, sourcePaths };
    } catch (error) {
      const message = sanitizeErrorMessage(error);
      await ctx.runMutation(api.documents.updateDocumentStatus, {
        documentId,
        status: "failed",
        errorMessage: message,
      });
      throw new Error(message);
    }
  },
});

export const ask = action({
  args: {
    question: v.string(),
    documentId: v.optional(v.id("documents")),
  },
  handler: async (ctx, args): Promise<AskActionResult> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const parsedQuestion = questionSchema.safeParse(args.question);
    if (!parsedQuestion.success) {
      throw new Error(parsedQuestion.error.issues[0]?.message ?? "Invalid question.");
    }
    const question = parsedQuestion.data;

    // Reserve the hourly slot in a single mutation before external work starts.
    const queryId = await ctx.runMutation(api.documents.reserveAssistantQuery, {
      documentId: args.documentId,
    });

    const documents: Doc<"documents">[] = await ctx.runQuery(api.documents.listDocuments, {});
    let target: Doc<"documents"> | undefined = documents.find((doc) => doc.status === "ready");
    if (args.documentId) {
      target = documents.find((doc) => doc._id === args.documentId);
      if (!target) throw new Error("Document not found");
    }

    const finish = async (result: AskActionResult): Promise<AskActionResult> => {
      await ctx.runMutation(api.documents.markAssistantQueryAnswered, {
        queryId,
        answered: result.answered,
      });
      return result;
    };

    if (!target) {
      return await finish(buildDeclineResult("No indexed documentation is available yet."));
    }

    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) throw new Error("Missing GEMINI_API_KEY in Convex environment variables.");
      const embeddingModel =
        process.env.GEMINI_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL;
      const chatModel = process.env.GEMINI_MODEL?.trim() || DEFAULT_CHAT_MODEL;
      const minScore = Number(process.env.RAG_MIN_SCORE ?? RAG_DEFAULT_MIN_SCORE);

      const [queryEmbedding] = await embedTexts([question], {
        apiKey,
        model: embeddingModel,
      });

      const documentFilter: Id<"documents"> = args.documentId ?? target._id;
      // Scope the vector search to the selected document before the top-k
      // limit is applied. Ownership was already verified above (target comes
      // from the signed-in user's documents), and getChunks re-checks userId.
      // Convex vector filters support one equality field (or OR), so filtering
      // by documentId is the correct scope for this query.
      const searchResults: Array<{ _id: Id<"documentChunks">; _score: number }> =
        await ctx.vectorSearch("documentChunks", "by_embedding", {
          vector: queryEmbedding,
          limit: 20,
          filter: (q) => q.eq("documentId", documentFilter),
        });

      const prefiltered = searchResults.filter(
        (result) => result._score >= (Number.isFinite(minScore) ? minScore : RAG_DEFAULT_MIN_SCORE),
      );
      const aboveThreshold = prefiltered.slice(0, 12);
      if (aboveThreshold.length === 0) {
        return await finish(
          buildDeclineResult("No documentation chunk passed the relevance threshold."),
        );
      }

      const chunkIds = aboveThreshold.map((result) => result._id);
      const chunkDocs: ChunkResult[] = await ctx.runQuery(api.documents.getChunks, {
        ids: chunkIds,
      });
      const chunkById = new Map<string, ChunkResult>(
        chunkDocs.map((chunk) => [chunk._id as string, chunk]),
      );
      const retrieved: Array<{
        sourcePath: string;
        chunkIndex: number;
        heading: string;
        content: string;
        score: number;
      }> = aboveThreshold
        .map((result) => {
          const chunk = chunkById.get(result._id as string);
          if (!chunk || chunk.documentId !== documentFilter) return null;
          return {
            sourcePath: chunk.sourcePath,
            chunkIndex: chunk.chunkIndex,
            heading: chunk.heading,
            content: chunk.content,
            score: result._score,
          };
        })
        .filter(
          (
            item,
          ): item is {
            sourcePath: string;
            chunkIndex: number;
            heading: string;
            content: string;
            score: number;
          } => item !== null,
        )
        .slice(0, 6);

      if (retrieved.length === 0) {
        return await finish(buildDeclineResult("Retrieved chunks could not be loaded."));
      }

      const sourcesBlock = buildRagContextSources(retrieved);
      const modelAnswer = await callRagModel({
        apiKey,
        model: chatModel,
        question,
        sourcesBlock,
      });

      if (!modelAnswer.answered) {
        return await finish({
          answered: false,
          answer:
            modelAnswer.answer.trim() && modelAnswer.answer.trim().length > 8
              ? modelAnswer.answer.trim()
              : buildDeclineResult("The documentation does not cover this question.").answer,
          citations: [],
          declineReason: "The model reported that the indexed documentation does not answer the question.",
          sources: retrieved.map(({ sourcePath, chunkIndex, heading }) => ({
            sourcePath,
            chunkIndex,
            heading,
          })),
          documentId: args.documentId ?? target._id,
        });
      }

      const { valid, rejected } = verifyCitations(modelAnswer.citations, retrieved);
      if (valid.length === 0) {
        return await finish({
          ...buildDeclineResult(
            rejected.length > 0
              ? "All candidate citations failed verification against retrieved documentation."
              : "The answer did not include a verifiable citation.",
          ),
          sources: retrieved.map(({ sourcePath, chunkIndex, heading }) => ({
            sourcePath,
            chunkIndex,
            heading,
          })),
          documentId: args.documentId ?? target._id,
        });
      }

      return await finish({
        answered: true,
        answer: modelAnswer.answer.trim(),
        citations: valid,
        confidence: modelAnswer.confidence,
        sources: retrieved.map(({ sourcePath, chunkIndex, heading }) => ({
          sourcePath,
          chunkIndex,
          heading,
        })),
        documentId: args.documentId ?? target._id,
      });
    } catch (error) {
      const message = sanitizeErrorMessage(error);
      try {
        await ctx.runMutation(api.documents.markAssistantQueryAnswered, {
          queryId,
          answered: false,
        });
      } catch {
        // Best-effort status update; do not mask the original error.
      }
      throw new Error(message);
    }
  },
});
