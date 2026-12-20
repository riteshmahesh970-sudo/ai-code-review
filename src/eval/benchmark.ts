import { buildSnapshot } from "../../src/convex/lib/evidence";
import { verifyAndNormalizeFindings } from "../../src/convex/lib/findings";
import type { BenchmarkCategory, BenchmarkSeedCase } from "../../tests/fixtures/benchmarkCases";

export type BenchmarkCaseOutcome = {
  id: string;
  category: BenchmarkCategory;
  trueFindingRetained: boolean;
  severityMerged: boolean;
  duplicateRemoved: boolean;
  unsupportedRejected: number;
  unsupportedExpected: number;
  invalidRejected: boolean;
  evidenceVerified: boolean;
  evidenceMatchesSourceLine: boolean;
  retainedCount: number;
};

export type BenchmarkSummary = {
  caseCount: number;
  trueRetained: number;
  retentionRate: number;
  precision: number;
  recall: number;
  f1: number;
  duplicatesRemoved: number;
  duplicatesExpected: number;
  duplicateRemovalRate: number;
  unsupportedRejected: number;
  unsupportedExpected: number;
  unsupportedRejectionRate: number;
  invalidRejected: number;
  invalidExpected: number;
  evidenceVerified: number;
  evidenceMatchesSourceLine: number;
  byCategory: Array<{
    category: BenchmarkCategory;
    cases: number;
    trueRetained: number;
    unsupportedRejected: number;
    duplicatesRemoved: number;
  }>;
  cases: BenchmarkCaseOutcome[];
};

/**
 * Runs the deterministic post-processing pipeline against synthetic raw agent
 * output. This measures validation, evidence verification and deduplication,
 * not the language model itself.
 */
export function runBenchmark(cases: BenchmarkSeedCase[]): BenchmarkSummary {
  const outcomes: BenchmarkCaseOutcome[] = [];
  let totalRetained = 0;

  for (const seed of cases) {
    const snapshot = buildSnapshot([
      { path: seed.path, content: seed.lines.join("\n"), truncated: false },
    ]);
    const trueFinding = {
      findingId: `${seed.id}-true`,
      severity: seed.severity,
      filePath: seed.path,
      lineNumber: seed.issueLine,
      category: seed.findingCategory,
      description: seed.description,
      suggestedFix: seed.suggestedFix,
    };
    const duplicateFinding = {
      ...trueFinding,
      findingId: `${seed.id}-dup`,
      // Downgraded duplicate from a second agent; merge must keep the max severity.
      severity: "LOW",
      description: `${seed.description} (reported by another agent)`,
    };
    const hallucinatedFile = {
      ...trueFinding,
      findingId: `${seed.id}-hallucinated`,
      filePath: "src/this-file-does-not-exist.ts",
      lineNumber: 1,
    };
    const outOfRange = {
      ...trueFinding,
      findingId: `${seed.id}-line`,
      lineNumber: seed.lines.length + 50,
    };
    const invalidSchema = {
      ...trueFinding,
      findingId: `${seed.id}-invalid`,
      severity: "UNKNOWN",
    };

    const result = verifyAndNormalizeFindings({
      findings: [trueFinding, duplicateFinding, hallucinatedFile, outOfRange, invalidSchema],
      snapshot,
      sourceAgents: ["Security_Auditor", "Logic_Reasoner"],
    });

    totalRetained += result.findings.length;
    const retained = result.findings.find(
      (finding) =>
        finding.filePath === seed.path &&
        finding.lineNumber === seed.issueLine &&
        finding.category === seed.findingCategory,
    );
    const expectedLine = seed.lines[seed.issueLine - 1]?.trim() ?? "";
    const evidenceMatches =
      Boolean(retained?.evidence.verified) &&
      expectedLine.length > 0 &&
      Boolean(retained?.evidence.snippet.includes(expectedLine));

    outcomes.push({
      id: seed.id,
      category: seed.category,
      trueFindingRetained: Boolean(retained),
      severityMerged: retained?.severity === seed.severity,
      duplicateRemoved: result.duplicatesRemoved === 1,
      unsupportedRejected: result.unsupportedRemoved,
      unsupportedExpected: 2,
      invalidRejected: result.rejected.some((item) => item.reason.includes("schema")),
      evidenceVerified: result.findings.every((finding) => finding.evidence.verified),
      evidenceMatchesSourceLine: evidenceMatches,
      retainedCount: result.findings.length,
    });
  }

  const count = outcomes.length || 1;
  const trueRetained = outcomes.filter((outcome) => outcome.trueFindingRetained).length;
  const duplicatesRemoved = outcomes.filter((outcome) => outcome.duplicateRemoved).length;
  const unsupportedRejected = outcomes.reduce((sum, outcome) => sum + outcome.unsupportedRejected, 0);
  const unsupportedExpected = outcomes.reduce((sum, outcome) => sum + outcome.unsupportedExpected, 0);
  const invalidRejected = outcomes.filter((outcome) => outcome.invalidRejected).length;
  const precision = totalRetained > 0 ? trueRetained / totalRetained : 0;
  const recall = trueRetained / count;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  const categories: BenchmarkCategory[] = ["logic", "maintainability", "documentation", "performance"];

  return {
    caseCount: outcomes.length,
    trueRetained,
    retentionRate: trueRetained / count,
    precision,
    recall,
    f1,
    duplicatesRemoved,
    duplicatesExpected: outcomes.length,
    duplicateRemovalRate: duplicatesRemoved / count,
    unsupportedRejected,
    unsupportedExpected,
    unsupportedRejectionRate: unsupportedExpected > 0 ? unsupportedRejected / unsupportedExpected : 0,
    invalidRejected,
    invalidExpected: outcomes.length,
    evidenceVerified: outcomes.filter((outcome) => outcome.evidenceVerified).length,
    evidenceMatchesSourceLine: outcomes.filter((outcome) => outcome.evidenceMatchesSourceLine).length,
    byCategory: categories.map((category) => {
      const group = outcomes.filter((outcome) => outcome.category === category);
      return {
        category,
        cases: group.length,
        trueRetained: group.filter((outcome) => outcome.trueFindingRetained).length,
        unsupportedRejected: group.reduce((sum, outcome) => sum + outcome.unsupportedRejected, 0),
        duplicatesRemoved: group.filter((outcome) => outcome.duplicateRemoved).length,
      };
    }),
    cases: outcomes,
  };
}
