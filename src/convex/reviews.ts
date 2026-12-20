import { v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  evaluateReviewRateLimits,
  isDuplicateReview,
  readLimitsFromEnv,
} from "./lib/limits";
import { assertOwnership, canAccessOwnedResource } from "./lib/access";
import { normalizeRepoUrl } from "./lib/schemas";
import { sanitizeErrorMessage } from "./lib/sanitize";

const DAY_MS = 24 * 60 * 60 * 1000;

const verdict = v.union(
  v.literal("APPROVED"),
  v.literal("CHANGES_REQUESTED"),
  v.literal("CRITICAL_BLOCKER"),
  v.literal("INCOMPLETE_REVIEW"),
);

const severity = v.union(
  v.literal("LOW"),
  v.literal("MEDIUM"),
  v.literal("HIGH"),
  v.literal("CRITICAL"),
);

const category = v.union(
  v.literal("SECURITY"),
  v.literal("PERFORMANCE"),
  v.literal("LOGIC"),
  v.literal("STYLE"),
);

const evidenceValidator = v.object({
  verified: v.boolean(),
  snippet: v.string(),
  lineStart: v.number(),
  lineEnd: v.number(),
});

const agentRunStatus = v.union(
  v.literal("pending"),
  v.literal("processing"),
  v.literal("completed"),
  v.literal("failed"),
  v.literal("skipped"),
);

async function requireIdentity(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  return identity;
}

async function requireOwnedReview(ctx: QueryCtx | MutationCtx, reviewId: Id<"reviews">) {
  const identity = await requireIdentity(ctx);
  const review = await ctx.db.get(reviewId);
  if (!review) throw new Error("Review not found");
  assertOwnership(identity.subject, review.userId, "Review not found");
  return review;
}

export const create = mutation({
  args: { repoUrl: v.string() },
  handler: async (ctx, args) => {
    const identity = await requireIdentity(ctx);
    const repoUrl = normalizeRepoUrl(args.repoUrl);
    const now = Date.now();

    const recent = await ctx.db
      .query("reviews")
      .withIndex("by_user_created", (q) =>
        q.eq("userId", identity.subject).gte("createdAt", now - DAY_MS),
      )
      .collect();

    // Duplicate submission guard: reuse an active or very recent review.
    const duplicate = recent.find(
      (review) =>
        isDuplicateReview([review], repoUrl, now) && review.repoUrl === repoUrl,
    );
    if (duplicate) return duplicate._id;

    const limits = readLimitsFromEnv(process.env);
    const rate = evaluateReviewRateLimits(
      recent.map((review) => review.createdAt),
      now,
      limits,
    );
    if (!rate.allowed) throw new Error(rate.reason);

    return await ctx.db.insert("reviews", {
      userId: identity.subject,
      repoUrl,
      status: "pending",
      createdAt: now,
    });
  },
});

// Check ownership and claim the work in the same transaction. A concurrent
// caller that sees an existing claim must skip all external requests.
export const claimPending = internalMutation({
  args: { reviewId: v.id("reviews") },
  handler: async (ctx, args) => {
    const review = await requireOwnedReview(ctx, args.reviewId);
    if (review.status !== "pending") return null;
    const startedAt = Date.now();
    await ctx.db.patch(args.reviewId, { status: "analyzing", startedAt });
    return { repoUrl: review.repoUrl, startedAt };
  },
});

// No client can reset an existing claim to pending.
export const updateStatus = internalMutation({
  args: {
    reviewId: v.id("reviews"),
    status: v.union(v.literal("reasoning"), v.literal("auditing")),
  },
  handler: async (ctx, args) => {
    await requireOwnedReview(ctx, args.reviewId);
    await ctx.db.patch(args.reviewId, { status: args.status });
  },
});

export const complete = mutation({
  args: {
    reviewId: v.id("reviews"),
    executionMetadata: v.object({
      tokensConsumed: v.number(),
      latencyMs: v.number(),
      agentsInvoked: v.array(v.string()),
      cacheHit: v.boolean(),
      inputTokens: v.optional(v.number()),
      outputTokens: v.optional(v.number()),
      estimatedCostUsd: v.optional(v.number()),
      pricingNote: v.optional(v.string()),
      failedAgents: v.optional(v.array(v.string())),
      model: v.optional(v.string()),
    }),
    reviewSummary: v.object({
      status: verdict,
      confidenceScore: v.number(),
      summary: v.optional(v.string()),
    }),
    deterministicMetrics: v.object({
      cyclomaticComplexityDelta: v.number(),
      testCoverageImpact: v.string(),
    }),
    coverage: v.optional(
      v.object({
        repositoryTreeTruncated: v.boolean(),
        eligibleFiles: v.number(),
        selectedFiles: v.number(),
        processedFiles: v.number(),
        skippedFiles: v.array(v.object({ path: v.string(), reason: v.string() })),
        truncatedFiles: v.array(v.string()),
        coverageRatio: v.number(),
        maxFiles: v.number(),
        partial: v.boolean(),
        limitations: v.array(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    await requireOwnedReview(ctx, args.reviewId);
    await ctx.db.patch(args.reviewId, {
      status: "completed",
      executionMetadata: args.executionMetadata,
      reviewSummary: args.reviewSummary,
      deterministicMetrics: args.deterministicMetrics,
      coverage: args.coverage,
      completedAt: Date.now(),
    });
  },
});

export const fail = mutation({
  args: { reviewId: v.id("reviews"), errorMessage: v.string() },
  handler: async (ctx, args) => {
    await requireOwnedReview(ctx, args.reviewId);
    await ctx.db.patch(args.reviewId, {
      status: "failed",
      errorMessage: sanitizeErrorMessage(args.errorMessage),
      completedAt: Date.now(),
    });
  },
});

export const addFinding = mutation({
  args: {
    reviewId: v.id("reviews"),
    findingId: v.string(),
    severity,
    filePath: v.string(),
    lineNumber: v.number(),
    category,
    description: v.string(),
    suggestedFix: v.string(),
    evidence: v.optional(evidenceValidator),
    sourceAgents: v.optional(v.array(v.string())),
    confidence: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireOwnedReview(ctx, args.reviewId);
    await ctx.db.insert("findings", {
      reviewId: args.reviewId,
      findingId: args.findingId,
      severity: args.severity,
      filePath: args.filePath,
      lineNumber: args.lineNumber,
      category: args.category,
      description: args.description,
      suggestedFix: args.suggestedFix,
      evidence: args.evidence,
      sourceAgents: args.sourceAgents,
      confidence: args.confidence,
    });
  },
});

export const addFindings = mutation({
  args: {
    reviewId: v.id("reviews"),
    findings: v.array(
      v.object({
        findingId: v.string(),
        severity,
        filePath: v.string(),
        lineNumber: v.number(),
        category,
        description: v.string(),
        suggestedFix: v.string(),
        evidence: v.optional(evidenceValidator),
        sourceAgents: v.optional(v.array(v.string())),
        confidence: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    await requireOwnedReview(ctx, args.reviewId);
    for (const finding of args.findings) {
      await ctx.db.insert("findings", { reviewId: args.reviewId, ...finding });
    }
    return args.findings.length;
  },
});

export const createAgentRuns = mutation({
  args: {
    reviewId: v.id("reviews"),
    agents: v.array(
      v.object({
        agent: v.string(),
        role: v.string(),
        order: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const review = await requireOwnedReview(ctx, args.reviewId);
    const existing = await ctx.db
      .query("agentRuns")
      .withIndex("by_review", (q) => q.eq("reviewId", args.reviewId))
      .collect();
    if (existing.length > 0) return;
    for (const agent of args.agents) {
      await ctx.db.insert("agentRuns", {
        reviewId: args.reviewId,
        userId: review.userId,
        agent: agent.agent,
        role: agent.role,
        status: "pending",
        order: agent.order,
      });
    }
  },
});

export const updateAgentRun = mutation({
  args: {
    reviewId: v.id("reviews"),
    agent: v.string(),
    status: agentRunStatus,
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    tokens: v.optional(v.number()),
    findingsCount: v.optional(v.number()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireOwnedReview(ctx, args.reviewId);
    const run = await ctx.db
      .query("agentRuns")
      .withIndex("by_review_agent", (q) =>
        q.eq("reviewId", args.reviewId).eq("agent", args.agent),
      )
      .first();
    if (!run) return;
    const patch: Record<string, unknown> = { status: args.status };
    if (args.startedAt !== undefined) patch.startedAt = args.startedAt;
    if (args.completedAt !== undefined) patch.completedAt = args.completedAt;
    if (args.durationMs !== undefined) patch.durationMs = args.durationMs;
    if (args.inputTokens !== undefined) patch.inputTokens = args.inputTokens;
    if (args.outputTokens !== undefined) patch.outputTokens = args.outputTokens;
    if (args.tokens !== undefined) patch.tokens = args.tokens;
    if (args.findingsCount !== undefined) patch.findingsCount = args.findingsCount;
    if (args.error !== undefined) patch.error = sanitizeErrorMessage(args.error);
    await ctx.db.patch(run._id, patch);
  },
});

export const listByUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    return await ctx.db
      .query("reviews")
      .withIndex("by_user_created", (q) => q.eq("userId", identity.subject))
      .order("desc")
      .collect();
  },
});

export const get = query({
  args: { reviewId: v.id("reviews") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const review = await ctx.db.get(args.reviewId);
    if (!review || !canAccessOwnedResource(identity.subject, review.userId)) return null;

    const findings = await ctx.db
      .query("findings")
      .withIndex("by_review", (q) => q.eq("reviewId", args.reviewId))
      .collect();

    const agentRuns = await ctx.db
      .query("agentRuns")
      .withIndex("by_review", (q) => q.eq("reviewId", args.reviewId))
      .collect();

    return {
      ...review,
      findings,
      agentRuns: agentRuns.sort((a, b) => a.order - b.order),
    };
  },
});
