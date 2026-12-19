import { describe, expect, it } from "vitest";
import {
  normalizeRepoUrl,
  parseGitHubRepoUrl,
  questionSchema,
  safeJsonParse,
  validateRagAnswer,
  validateSpecialistOutput,
  validateSynthesisOutput,
} from "../../src/convex/lib/schemas";

const validFinding = {
  findingId: "SECURITY-src/a.ts-3",
  severity: "HIGH",
  filePath: "src/a.ts",
  lineNumber: 3,
  category: "SECURITY",
  description: "Unvalidated input reaches a query.",
  suggestedFix: "Use a parameterized query.",
};

describe("repository URL validation", () => {
  it("accepts public GitHub repository URLs", () => {
    expect(parseGitHubRepoUrl("https://github.com/owner/repo")).toEqual({ owner: "owner", repo: "repo" });
    expect(parseGitHubRepoUrl("https://github.com/owner/repo.git")).toEqual({ owner: "owner", repo: "repo" });
  });

  it("rejects non-GitHub, insecure, credentialed and malformed URLs", () => {
    expect(parseGitHubRepoUrl("http://github.com/owner/repo")).toBeNull();
    expect(parseGitHubRepoUrl("https://gitlab.com/owner/repo")).toBeNull();
    expect(parseGitHubRepoUrl("https://user:pass@github.com/owner/repo")).toBeNull();
    expect(parseGitHubRepoUrl("https://github.com/owner")).toBeNull();
    expect(parseGitHubRepoUrl("https://github.com/owner/repo/tree/main")).toBeNull();
    expect(parseGitHubRepoUrl("not a url")).toBeNull();
    expect(parseGitHubRepoUrl("https://github.com/owner/..")).toBeNull();
  });

  it("normalizes repository URLs", () => {
    expect(normalizeRepoUrl(" https://github.com/Owner/Repo.git ")).toBe("https://github.com/Owner/Repo");
    expect(() => normalizeRepoUrl("https://example.com/a/b")).toThrow(/Only public/);
  });
});

describe("model response validation", () => {
  it("accepts a valid specialist finding array", () => {
    const result = validateSpecialistOutput([validFinding]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value[0].category).toBe("SECURITY");
  });

  it("rejects invalid specialist responses", () => {
    expect(validateSpecialistOutput({ findings: [validFinding] }).ok).toBe(false);
    expect(validateSpecialistOutput("not json").ok).toBe(false);
    expect(validateSpecialistOutput([{ ...validFinding, severity: "URGENT" }]).ok).toBe(false);
    expect(validateSpecialistOutput([{ ...validFinding, description: "" }]).ok).toBe(false);
    expect(validateSpecialistOutput([{ ...validFinding, lineNumber: "3" }]).ok).toBe(false);
    expect(validateSpecialistOutput(Array.from({ length: 101 }, () => validFinding)).ok).toBe(false);
  });

  it("validates synthesis output including confidence bounds", () => {
    const ok = validateSynthesisOutput({
      findings: [validFinding],
      confidenceScore: 0.8,
      summary: "One issue found.",
    });
    expect(ok.ok).toBe(true);
    expect(
      validateSynthesisOutput({ findings: [], confidenceScore: 1.5, summary: "x" }).ok,
    ).toBe(false);
    expect(validateSynthesisOutput({ findings: [], confidenceScore: 0.5 }).ok).toBe(false);
  });

  it("validates RAG answers and applies citation defaults", () => {
    const result = validateRagAnswer({
      answered: true,
      answer: "Auth uses email OTP.",
      citations: [{ sourcePath: "README.md", chunkIndex: 0 }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.citations[0].quote).toBe("");
      expect(result.value.confidence).toBe(0);
    }
    expect(validateRagAnswer({ answered: "yes", answer: "x", citations: [] }).ok).toBe(false);
  });

  it("parses JSON without throwing", () => {
    expect(safeJsonParse("{\"a\":1}")).toEqual({ a: 1 });
    expect(safeJsonParse("{broken")).toBeNull();
  });
});

describe("question input validation", () => {
  it("accepts normal questions and rejects too short or too long input", () => {
    expect(questionSchema.safeParse("How does auth work?").success).toBe(true);
    expect(questionSchema.safeParse("hi").success).toBe(false);
    expect(questionSchema.safeParse("x".repeat(501)).success).toBe(false);
  });
});
