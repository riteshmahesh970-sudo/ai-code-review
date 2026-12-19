import { v } from "convex/values";
import { action } from "./_generated/server";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { normalizeFilePath } from "./lib/evidence";
import {
  deriveVerdict,
  verifyAndNormalizeFindings,
  type VerifiedFinding,
} from "./lib/findings";
import { fetchWithRetry, HttpError, readJsonSafely } from "./lib/http";
import { loadRepositorySnapshot } from "./lib/repository";
import { estimateCostUsd, readPricingFromEnv } from "./lib/pricing";
import {
  buildSpecialistSystemPrompt,
  buildSpecialistUserPrompt,
  buildSynthesisSystemPrompt,
  buildSynthesisUserPrompt,
} from "./lib/prompts";
import {
  validateSpecialistOutput,
  validateSynthesisOutput,
  type RawFinding,
  type SynthesisOutput,
} from "./lib/schemas";
import { sanitizeErrorMessage } from "./lib/sanitize";

const DEFAULT_MODEL = "gemini-3.6-flash";
const GEMINI_TIMEOUT_MS = 60_000;
const GEMINI_TRANSPORT_RETRIES = 1;
const GEMINI_MAX_VALIDATION_ATTEMPTS = 2;

type GeminiUsage = { inputTokens: number; outputTokens: number };

type SpecialistConfig = {
  agent: string;
  role: string;
  focus: string;
};

const SPECIALISTS: SpecialistConfig[] = [
  {
    agent: "Security_Auditor",
    role: "Security review",
    focus:
      "security vulnerabilities, authentication/authorization mistakes, injection risks, secret exposure, unsafe input handling, and trust-boundary issues",
  },
  {
    agent: "Logic_Reasoner",
    role: "Correctness review",
    focus:
      "correctness, edge cases, state management, concurrency, error handling, and likely runtime bugs",
  },
  {
    agent: "Performance_Reviewer",
    role: "Performance review",
    focus:
      "algorithmic complexity, unnecessary work, I/O patterns, memory growth, caching, and scalability risks",
  },
];

const SYNTHESIZER = {
  agent: "Review_Synthesizer",
  role: "Synthesis and verification",
};

const FINDING_ITEM_GEMINI_SCHEMA = {
  type: "object",
  properties: {
    findingId: { type: "string" },
    severity: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"] },
    filePath: { type: "string" },
    lineNumber: { type: "integer" },
    category: { type: "string", enum: ["SECURITY", "PERFORMANCE", "LOGIC", "STYLE"] },
    description: { type: "string" },
    suggestedFix: { type: "string" },
  },
  required: [
    "findingId",
    "severity",
    "filePath",
    "lineNumber",
    "category",
    "description",
    "suggestedFix",
  ],
};

const SPECIALIST_GEMINI_SCHEMA = {
  type: "array",
  items: FINDING_ITEM_GEMINI_SCHEMA,
};

const SYNTHESIS_GEMINI_SCHEMA = {
  type: "object",
  properties: {
    findings: { type: "array", items: FINDING_ITEM_GEMINI_SCHEMA },
    confidenceScore: { type: "number" },
    summary: { type: "string" },
  },
  required: ["findings", "confidenceScore", "summary"],
};

type GeminiCallOptions<T> = {
  apiKey: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema: unknown;
  validate: (input: unknown) => { ok: true; value: T } | { ok: false; error: string };
};

async function callGeminiJson<T>(
  options: GeminiCallOptions<T>,
): Promise<{ data: T; usage: GeminiUsage }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    options.model,
  )}:generateContent`;

  let lastError: unknown;
  for (let attempt = 1; attempt <= GEMINI_MAX_VALIDATION_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetchWithRetry(
        url,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": options.apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: options.systemInstruction }] },
            contents: [{ role: "user", parts: [{ text: options.userPrompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              responseSchema: options.responseSchema,
              temperature: 0.1,
            },
          }),
        },
        {
          timeoutMs: GEMINI_TIMEOUT_MS,
          retries: GEMINI_TRANSPORT_RETRIES,
          baseDelayMs: 800,
          maxDelayMs: 4_000,
        },
      );

      const payload = await readJsonSafely<{
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
        };
      }>(response);
      const text =
        payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
      const usage: GeminiUsage = {
        inputTokens: payload.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: payload.usageMetadata?.candidatesTokenCount ?? 0,
      };

      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error("Model response was not valid JSON.");
      }
      const validated = options.validate(parsed);
      if (!validated.ok) {
        throw new Error(`Model response failed validation: ${validated.error}`);
      }
      return { data: validated.value, usage };
    } catch (error) {
      lastError = error;
      if (error instanceof HttpError) {
        // Auth and request errors will not improve on retry.
        if (!error.retryable) throw error;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Model request failed.");
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

type SpecialistExecution = {
  agent: string;
  ok: boolean;
  findings: RawFinding[];
  usage: GeminiUsage;
  error?: string;
};

function findSourceAgents(
  finding: Pick<RawFinding, "filePath" | "lineNumber">,
  results: SpecialistExecution[],
): string[] {
  const path = normalizeFilePath(finding.filePath);
  const line = Math.round(finding.lineNumber);
  const agents = results
    .filter(
      (result) =>
        result.ok &&
        result.findings.some(
          (item) => normalizeFilePath(item.filePath) === path && Math.round(item.lineNumber) === line,
        ),
    )
    .map((result) => result.agent);
  return agents.length > 0 ? agents : [SYNTHESIZER.agent];
}

export const run = action({
  args: {
    reviewId: v.optional(v.id("reviews")),
    repoUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    let reviewId: Id<"reviews">;
    if (args.reviewId) {
      reviewId = args.reviewId;
    } else {
      if (!args.repoUrl) throw new Error("Provide a reviewId or repoUrl.");
      reviewId = await ctx.runMutation(api.reviews.create, { repoUrl: args.repoUrl });
    }

    const review = await ctx.runQuery(api.reviews.get, { reviewId });
    if (!review) throw new Error("Review not found");
    // Idempotent guard: a review is processed at most once.
    if (review.status !== "pending") return reviewId;

    const started = Date.now();
    const terminalAgents = new Set<string>();
    const agentIds = [...SPECIALISTS, SYNTHESIZER];

    const markAgent = async (
      agent: string,
      patch: {
        status: "pending" | "processing" | "completed" | "failed" | "skipped";
        startedAt?: number;
        completedAt?: number;
        durationMs?: number;
        inputTokens?: number;
        outputTokens?: number;
        tokens?: number;
        findingsCount?: number;
        error?: string;
      },
    ) => {
      if (patch.status === "completed" || patch.status === "failed" || patch.status === "skipped") {
        terminalAgents.add(agent);
      }
      await ctx.runMutation(api.reviews.updateAgentRun, {
        reviewId,
        agent,
        ...patch,
      });
    };

    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) throw new Error("Missing GEMINI_API_KEY in Convex environment variables.");
      const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;

      await ctx.runMutation(api.reviews.updateStatus, { reviewId, status: "analyzing" });
      await ctx.runMutation(api.reviews.createAgentRuns, {
        reviewId,
        agents: agentIds.map((item, index) => ({
          agent: item.agent,
          role: item.role,
          order: index,
        })),
      });

      const repository = await loadRepositorySnapshot(review.repoUrl);
      const coverage = repository.coverage;

      // Empty or unsupported repositories complete as an explicit incomplete review.
      if (repository.selectedPaths.length === 0) {
        const summary =
          "No supported source files were found in this repository, so no code was reviewed. This is not an approval.";
        for (const item of agentIds) {
          await markAgent(item.agent, {
            status: "skipped",
            error: "Skipped: no eligible source files.",
          });
        }
        await ctx.runMutation(api.reviews.complete, {
          reviewId,
          executionMetadata: {
            tokensConsumed: 0,
            inputTokens: 0,
            outputTokens: 0,
            latencyMs: Date.now() - started,
            agentsInvoked: [],
            cacheHit: false,
            failedAgents: [],
            model,
          },
          reviewSummary: {
            status: "INCOMPLETE_REVIEW",
            confidenceScore: 0,
            summary,
          },
          deterministicMetrics: {
            cyclomaticComplexityDelta: 0,
            testCoverageImpact: "No files were reviewed. Test coverage was not measured.",
          },
          coverage,
        });
        return reviewId;
      }

      await ctx.runMutation(api.reviews.updateStatus, { reviewId, status: "reasoning" });

      const specialistResults = await Promise.all(
        SPECIALISTS.map(async (specialist): Promise<SpecialistExecution> => {
          const agentStarted = Date.now();
          await markAgent(specialist.agent, { status: "processing", startedAt: agentStarted });
          try {
            const result = await callGeminiJson({
              apiKey,
              model,
              systemInstruction: buildSpecialistSystemPrompt(specialist.agent, specialist.focus),
              userPrompt: buildSpecialistUserPrompt(repository.snapshot.context),
              responseSchema: SPECIALIST_GEMINI_SCHEMA,
              validate: validateSpecialistOutput,
            });
            const durationMs = Date.now() - agentStarted;
            await markAgent(specialist.agent, {
              status: "completed",
              completedAt: Date.now(),
              durationMs,
              inputTokens: result.usage.inputTokens,
              outputTokens: result.usage.outputTokens,
              tokens: result.usage.inputTokens + result.usage.outputTokens,
              findingsCount: result.data.length,
            });
            return {
              agent: specialist.agent,
              ok: true,
              findings: result.data,
              usage: result.usage,
            };
          } catch (error) {
            const durationMs = Date.now() - agentStarted;
            await markAgent(specialist.agent, {
              status: "failed",
              completedAt: Date.now(),
              durationMs,
              error: sanitizeErrorMessage(error),
            });
            return {
              agent: specialist.agent,
              ok: false,
              findings: [],
              usage: { inputTokens: 0, outputTokens: 0 },
              error: sanitizeErrorMessage(error),
            };
          }
        }),
      );

      const succeededSpecialists = specialistResults.filter((result) => result.ok);
      if (succeededSpecialists.length === 0) {
        await markAgent(SYNTHESIZER.agent, {
          status: "skipped",
          error: "Skipped: all specialist agents failed.",
        });
        throw new Error(
          `All specialist agents failed. ${specialistResults[0]?.error ?? "Check Gemini API access."}`,
        );
      }

      await ctx.runMutation(api.reviews.updateStatus, { reviewId, status: "auditing" });
      const synthStarted = Date.now();
      await markAgent(SYNTHESIZER.agent, { status: "processing", startedAt: synthStarted });

      const evidenceJson = specialistResults
        .filter((result) => result.ok)
        .map((result) => JSON.stringify({ agent: result.agent, findings: result.findings }))
        .join("\n");

      let synthesis: SynthesisOutput | null = null;
      let synthesisUsage: GeminiUsage = { inputTokens: 0, outputTokens: 0 };
      let synthesisError: string | undefined;

      try {
        const result = await callGeminiJson({
          apiKey,
          model,
          systemInstruction: buildSynthesisSystemPrompt(),
          userPrompt: buildSynthesisUserPrompt(repository.snapshot.context, evidenceJson),
          responseSchema: SYNTHESIS_GEMINI_SCHEMA,
          validate: validateSynthesisOutput,
        });
        synthesis = result.data;
        synthesisUsage = result.usage;
        await markAgent(SYNTHESIZER.agent, {
          status: "completed",
          completedAt: Date.now(),
          durationMs: Date.now() - synthStarted,
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          tokens: result.usage.inputTokens + result.usage.outputTokens,
          findingsCount: result.data.findings.length,
        });
      } catch (error) {
        synthesisError = sanitizeErrorMessage(error);
        await markAgent(SYNTHESIZER.agent, {
          status: "failed",
          completedAt: Date.now(),
          durationMs: Date.now() - synthStarted,
          error: synthesisError,
        });
      }

      // Graceful fallback: if synthesis fails, deterministically merge the
      // verified specialist findings instead of failing the whole review.
      const rawFindings: unknown[] = synthesis
        ? synthesis.findings
        : specialistResults.flatMap((result) => result.findings);

      const sourceAgentsFor = (finding: RawFinding) =>
        findSourceAgents(finding, specialistResults);

      // Attach agent attribution before normalization by tagging each raw item.
      const taggedFindings = rawFindings.map((item) => {
        if (typeof item !== "object" || item === null) return item;
        const candidate = item as Partial<RawFinding>;
        if (typeof candidate.filePath !== "string" || typeof candidate.lineNumber !== "number") {
          return item;
        }
        return { ...candidate, __agents: sourceAgentsFor(candidate as RawFinding) };
      });

      const normalized = verifyAndNormalizeFindings({
        findings: taggedFindings,
        snapshot: repository.snapshot,
      });

      const findingsWithAgents: VerifiedFinding[] = normalized.findings.map((finding) => {
        const raw = taggedFindings.find(
          (item): item is RawFinding & { __agents?: string[] } =>
            typeof item === "object" &&
            item !== null &&
            normalizeFilePath(String((item as RawFinding).filePath ?? "")) === finding.filePath &&
            Math.round(Number((item as RawFinding).lineNumber)) === finding.lineNumber,
        );
        return {
          ...finding,
          sourceAgents: raw?.__agents?.length ? raw.__agents : [SYNTHESIZER.agent],
        };
      });

      if (findingsWithAgents.length > 0) {
        await ctx.runMutation(api.reviews.addFindings, {
          reviewId,
          findings: findingsWithAgents.map((finding) => ({
            findingId: finding.findingId,
            severity: finding.severity,
            filePath: finding.filePath,
            lineNumber: finding.lineNumber,
            category: finding.category,
            description: finding.description,
            suggestedFix: finding.suggestedFix,
            evidence: finding.evidence,
            sourceAgents: finding.sourceAgents,
            confidence: finding.confidence,
          })),
        });
      }

      const verdict = deriveVerdict(findingsWithAgents, coverage);
      const confidence = synthesis ? clampConfidence(synthesis.confidenceScore) : 0;
      const summary = synthesis
        ? synthesis.summary
        : "The synthesis step failed. The findings below were merged deterministically from the specialist agents that succeeded and were verified against the repository snapshot.";

      const totalInputTokens =
        specialistResults.reduce((sum, result) => sum + result.usage.inputTokens, 0) +
        synthesisUsage.inputTokens;
      const totalOutputTokens =
        specialistResults.reduce((sum, result) => sum + result.usage.outputTokens, 0) +
        synthesisUsage.outputTokens;
      const pricing = readPricingFromEnv(process.env);
      const estimatedCostUsd = estimateCostUsd(
        { inputTokens: totalInputTokens, outputTokens: totalOutputTokens },
        pricing,
      );
      const failedAgents = [
        ...specialistResults.filter((result) => !result.ok).map((result) => result.agent),
        ...(synthesisError ? [SYNTHESIZER.agent] : []),
      ];
      const agentsInvoked = [
        ...succeededSpecialists.map((result) => result.agent),
        ...(synthesis ? [SYNTHESIZER.agent] : []),
      ];

      const coverageNote = coverage.partial
        ? `Partial review: ${coverage.processedFiles} of ${coverage.eligibleFiles} eligible files were processed.`
        : `All ${coverage.processedFiles} eligible files were processed.`;

      await ctx.runMutation(api.reviews.complete, {
        reviewId,
        executionMetadata: {
          tokensConsumed: totalInputTokens + totalOutputTokens,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          latencyMs: Date.now() - started,
          agentsInvoked,
          cacheHit: false,
          failedAgents,
          model,
          ...(estimatedCostUsd !== null && pricing
            ? {
                estimatedCostUsd,
                pricingNote: `Estimated from operator-configured prices (${pricing.source}). Verify against your billing statement.`,
              }
            : {}),
        },
        reviewSummary: {
          status: verdict,
          confidenceScore: confidence,
          summary,
        },
        deterministicMetrics: {
          cyclomaticComplexityDelta: 0,
          testCoverageImpact: `Static AI review only. ${coverageNote} Test coverage was not measured.`,
        },
        coverage,
      });

      return reviewId;
    } catch (error) {
      const message = sanitizeErrorMessage(error);
      for (const item of agentIds) {
        if (!terminalAgents.has(item.agent)) {
          try {
            await markAgent(item.agent, { status: "failed", error: message });
          } catch {
            // Best-effort cleanup; do not mask the original error.
          }
        }
      }
      try {
        await ctx.runMutation(api.reviews.fail, { reviewId, errorMessage: message });
      } catch {
        // Best-effort failure state.
      }
      throw new Error(message);
    }
  },
});
