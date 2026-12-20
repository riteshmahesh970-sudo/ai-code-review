import { z } from "zod";

export const severitySchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export const categorySchema = z.enum(["SECURITY", "PERFORMANCE", "LOGIC", "STYLE"]);
export type Severity = z.infer<typeof severitySchema>;
export type Category = z.infer<typeof categorySchema>;

export const findingSchema = z.object({
  findingId: z.string().min(1).max(160),
  severity: severitySchema,
  filePath: z.string().min(1).max(500),
  lineNumber: z.number().int().positive().max(1_000_000),
  category: categorySchema,
  description: z.string().min(1).max(2000),
  suggestedFix: z.string().min(1).max(4000),
});
export type Finding = z.infer<typeof findingSchema>;

/** Raw finding as returned by a model, before deterministic evidence checks. */
export const rawFindingSchema = z.object({
  findingId: z.string().max(160).optional().default(""),
  severity: severitySchema,
  filePath: z.string().min(1).max(500),
  lineNumber: z.number().finite(),
  category: categorySchema,
  description: z.string().min(1).max(2000),
  suggestedFix: z.string().min(1).max(4000),
});
export type RawFinding = z.infer<typeof rawFindingSchema>;

export const specialistOutputSchema = z.array(rawFindingSchema).max(100);

export const synthesisOutputSchema = z.object({
  findings: z.array(rawFindingSchema).max(100),
  confidenceScore: z.number().finite().min(0).max(1),
  summary: z.string().min(1).max(4000),
});
export type SynthesisOutput = z.infer<typeof synthesisOutputSchema>;

export const verdictSchema = z.enum([
  "APPROVED",
  "CHANGES_REQUESTED",
  "CRITICAL_BLOCKER",
  "INCOMPLETE_REVIEW",
]);
export type Verdict = z.infer<typeof verdictSchema>;

export const repoUrlSchema = z
  .string()
  .trim()
  .min(1, "Repository URL is required.")
  .max(300)
  .refine((value) => parseGitHubRepoUrl(value) !== null, {
    message: "Only public https://github.com/owner/repository URLs are supported.",
  });

export type RepoCoordinates = { owner: string; repo: string };

export function parseGitHubRepoUrl(repoUrl: string): RepoCoordinates | null {
  try {
    const url = new URL(repoUrl.trim());
    if (url.protocol !== "https:" || url.hostname !== "github.com") return null;
    if (url.username || url.password || url.port) return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length !== 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/, "");
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;
    if (owner === "." || owner === ".." || repo === "." || repo === "..") return null;
    return { owner, repo };
  } catch {
    return null;
  }
}

export function normalizeRepoUrl(repoUrl: string): string {
  const coords = parseGitHubRepoUrl(repoUrl);
  if (!coords) throw new Error("Only public https://github.com/owner/repository URLs are supported.");
  return `https://github.com/${coords.owner}/${coords.repo}`;
}

export const questionSchema = z
  .string()
  .trim()
  .min(3, "Question is too short.")
  .max(500, "Question is too long.");

export const citationSchema = z.object({
  sourcePath: z.string().min(1).max(500),
  chunkIndex: z.number().int().min(0),
  quote: z.string().max(600).optional().default(""),
});
export type Citation = z.infer<typeof citationSchema>;

export const ragAnswerSchema = z.object({
  answered: z.boolean(),
  answer: z.string().max(4000),
  citations: z.array(citationSchema).max(10),
  confidence: z.number().finite().min(0).max(1).optional().default(0),
});
export type RagAnswer = z.infer<typeof ragAnswerSchema>;

/** Safely parse JSON text. Returns null instead of throwing. */
export function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function validateSpecialistOutput(input: unknown): ValidationResult<RawFinding[]> {
  const parsed = specialistOutputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid specialist output." };
  }
  return { ok: true, value: parsed.data };
}

export function validateSynthesisOutput(input: unknown): ValidationResult<SynthesisOutput> {
  const parsed = synthesisOutputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid synthesis output." };
  }
  return { ok: true, value: parsed.data };
}

export function validateRagAnswer(input: unknown): ValidationResult<RagAnswer> {
  const parsed = ragAnswerSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid assistant output." };
  }
  return { ok: true, value: parsed.data };
}
