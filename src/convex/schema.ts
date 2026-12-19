import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { Infer, v } from "convex/values";

// default user roles. can add / remove based on the project as needed
export const ROLES = {
  ADMIN: "admin",
  USER: "user",
  MEMBER: "member",
} as const;

export const roleValidator = v.union(
  v.literal(ROLES.ADMIN),
  v.literal(ROLES.USER),
  v.literal(ROLES.MEMBER),
);
export type Role = Infer<typeof roleValidator>;

export const reviewStatusValidator = v.union(
  v.literal("pending"),
  v.literal("analyzing"),
  v.literal("reasoning"),
  v.literal("auditing"),
  v.literal("completed"),
  v.literal("failed"),
);

export const verdictValidator = v.union(
  v.literal("APPROVED"),
  v.literal("CHANGES_REQUESTED"),
  v.literal("CRITICAL_BLOCKER"),
  v.literal("INCOMPLETE_REVIEW"),
);

export const severityValidator = v.union(
  v.literal("LOW"),
  v.literal("MEDIUM"),
  v.literal("HIGH"),
  v.literal("CRITICAL"),
);

export const categoryValidator = v.union(
  v.literal("SECURITY"),
  v.literal("PERFORMANCE"),
  v.literal("LOGIC"),
  v.literal("STYLE"),
);

export const agentRunStatusValidator = v.union(
  v.literal("pending"),
  v.literal("processing"),
  v.literal("completed"),
  v.literal("failed"),
  v.literal("skipped"),
);

const skippedFileValidator = v.object({
  path: v.string(),
  reason: v.string(),
});

export const coverageValidator = v.object({
  repositoryTreeTruncated: v.boolean(),
  eligibleFiles: v.number(),
  selectedFiles: v.number(),
  processedFiles: v.number(),
  skippedFiles: v.array(skippedFileValidator),
  truncatedFiles: v.array(v.string()),
  coverageRatio: v.number(),
  maxFiles: v.number(),
  partial: v.boolean(),
  limitations: v.array(v.string()),
});

export const findingEvidenceValidator = v.object({
  verified: v.boolean(),
  snippet: v.string(),
  lineStart: v.number(),
  lineEnd: v.number(),
});

const schema = defineSchema(
  {
    // default auth tables using convex auth.
    ...authTables, // do not remove or modify

    // the users table is the default users table that is brought in by the authTables
    users: defineTable({
      name: v.optional(v.string()), // name of the user. do not remove
      image: v.optional(v.string()), // image of the user. do not remove
      email: v.optional(v.string()), // email of the user. do not remove
      emailVerificationTime: v.optional(v.number()), // email verification time. do not remove
      isAnonymous: v.optional(v.boolean()), // is the user anonymous. do not remove

      role: v.optional(roleValidator), // role of the user. do not remove
    }).index("email", ["email"]), // index for the email. do not remove or modify

    reviews: defineTable({
      userId: v.string(),
      repoUrl: v.string(),
      status: reviewStatusValidator,
      executionMetadata: v.optional(
        v.object({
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
      ),
      reviewSummary: v.optional(
        v.object({
          status: verdictValidator,
          confidenceScore: v.number(),
          summary: v.optional(v.string()),
        }),
      ),
      deterministicMetrics: v.optional(
        v.object({
          cyclomaticComplexityDelta: v.number(),
          testCoverageImpact: v.string(),
        }),
      ),
      coverage: v.optional(coverageValidator),
      errorMessage: v.optional(v.string()),
      startedAt: v.optional(v.number()),
      completedAt: v.optional(v.number()),
      createdAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_user_created", ["userId", "createdAt"])
      .index("by_created", ["createdAt"]),

    findings: defineTable({
      reviewId: v.id("reviews"),
      findingId: v.string(),
      severity: severityValidator,
      filePath: v.string(),
      lineNumber: v.number(),
      category: categoryValidator,
      description: v.string(),
      suggestedFix: v.string(),
      evidence: v.optional(findingEvidenceValidator),
      sourceAgents: v.optional(v.array(v.string())),
      confidence: v.optional(v.number()),
    })
      .index("by_review", ["reviewId"])
      .index("by_severity", ["severity"]),

    agentRuns: defineTable({
      reviewId: v.id("reviews"),
      userId: v.string(),
      agent: v.string(),
      role: v.string(),
      status: agentRunStatusValidator,
      startedAt: v.optional(v.number()),
      completedAt: v.optional(v.number()),
      durationMs: v.optional(v.number()),
      inputTokens: v.optional(v.number()),
      outputTokens: v.optional(v.number()),
      tokens: v.optional(v.number()),
      findingsCount: v.optional(v.number()),
      error: v.optional(v.string()),
      order: v.number(),
    })
      .index("by_review", ["reviewId"])
      .index("by_review_agent", ["reviewId", "agent"]),

    documents: defineTable({
      userId: v.string(),
      repoUrl: v.string(),
      title: v.string(),
      status: v.union(
        v.literal("pending"),
        v.literal("processing"),
        v.literal("ready"),
        v.literal("failed"),
      ),
      sourcePaths: v.array(v.string()),
      chunkCount: v.number(),
      embeddingModel: v.optional(v.string()),
      errorMessage: v.optional(v.string()),
      createdAt: v.number(),
      indexedAt: v.optional(v.number()),
    })
      .index("by_user", ["userId"])
      .index("by_user_created", ["userId", "createdAt"]),

    documentChunks: defineTable({
      documentId: v.id("documents"),
      userId: v.string(),
      chunkIndex: v.number(),
      sourcePath: v.string(),
      heading: v.string(),
      content: v.string(),
      embedding: v.array(v.number()),
      createdAt: v.number(),
    })
      .index("by_document", ["documentId"])
      .index("by_user", ["userId"])
      .vectorIndex("by_embedding", {
        vectorField: "embedding",
        dimensions: 768,
        filterFields: ["userId", "documentId"],
      }),

    assistantQueries: defineTable({
      userId: v.string(),
      documentId: v.optional(v.id("documents")),
      answered: v.boolean(),
      createdAt: v.number(),
    }).index("by_user_created", ["userId", "createdAt"]),
  },
  {
    schemaValidation: false,
  },
);

export default schema;
