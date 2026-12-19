import { describe, expect, it } from "vitest";
import { runBenchmark } from "../../src/eval/benchmark";
import { BENCHMARK_CASES } from "../fixtures/benchmarkCases";
import {
  compareReviews,
  filterAndSortFindings,
  filterAndSortReviews,
  formatDuration,
  reviewExportPayload,
  type UiFinding,
  type UiReview,
} from "../../src/lib/reviewFormat";
import { buildPrintableReportHtml, escapeHtml, openReviewPdf } from "../../src/lib/export";

describe("deterministic review pipeline benchmark", () => {
  const summary = runBenchmark(BENCHMARK_CASES);

  it("contains at least 20 cases across all four categories", () => {
    expect(summary.caseCount).toBeGreaterThanOrEqual(20);
    expect(summary.byCategory.map((item) => item.category)).toEqual([
      "logic",
      "maintainability",
      "documentation",
      "performance",
    ]);
    for (const category of summary.byCategory) {
      expect(category.cases).toBeGreaterThanOrEqual(5);
    }
  });

  it("measures validation, evidence verification and deduplication", () => {
    expect(summary.trueRetained).toBe(summary.caseCount);
    expect(summary.duplicatesRemoved).toBe(summary.duplicatesExpected);
    expect(summary.unsupportedRejected).toBe(summary.unsupportedExpected);
    expect(summary.invalidRejected).toBe(summary.invalidExpected);
    expect(summary.evidenceVerified).toBe(summary.caseCount);
    expect(summary.evidenceMatchesSourceLine).toBe(summary.caseCount);
    expect(summary.precision).toBe(1);
    expect(summary.recall).toBe(1);
  });
});

const findings: UiFinding[] = [
  {
    findingId: "f1",
    severity: "LOW",
    category: "STYLE",
    filePath: "src/z.ts",
    lineNumber: 5,
    description: "Unused variable in helper.",
    suggestedFix: "Remove it.",
  },
  {
    findingId: "f2",
    severity: "CRITICAL",
    category: "SECURITY",
    filePath: "src/a.ts",
    lineNumber: 12,
    description: "SQL injection in login query.",
    suggestedFix: "Parameterize the query.",
    evidence: { verified: true, snippet: ">   12 | SELECT * FROM users", lineStart: 10, lineEnd: 14 },
    sourceAgents: ["Security_Auditor"],
  },
  {
    findingId: "f3",
    severity: "MEDIUM",
    category: "PERFORMANCE",
    filePath: "src/b.ts",
    lineNumber: 3,
    description: "Repeated database query inside loop.",
    suggestedFix: "Batch the queries.",
  },
];

describe("review formatting helpers", () => {
  it("filters findings by search, severity and category", () => {
    expect(filterAndSortFindings(findings, { query: "injection" })).toHaveLength(1);
    expect(filterAndSortFindings(findings, { severity: "CRITICAL" })).toHaveLength(1);
    expect(filterAndSortFindings(findings, { category: "STYLE" })).toHaveLength(1);
    expect(filterAndSortFindings(findings, { query: "nomatch" })).toHaveLength(0);
  });

  it("sorts findings by severity, file and category", () => {
    expect(filterAndSortFindings(findings, { sort: "severity" }).map((item) => item.findingId)).toEqual([
      "f2",
      "f3",
      "f1",
    ]);
    expect(filterAndSortFindings(findings, { sort: "file" }).map((item) => item.findingId)).toEqual([
      "f2",
      "f3",
      "f1",
    ]);
    expect(filterAndSortFindings(findings, { sort: "category" }).map((item) => item.findingId)).toEqual([
      "f2",
      "f3",
      "f1",
    ]);
  });

  it("formats durations and filters review history", () => {
    expect(formatDuration(450)).toBe("450ms");
    expect(formatDuration(1500)).toBe("1.5s");
    expect(formatDuration(65_000)).toBe("1m 5s");
    expect(formatDuration(undefined)).toBe("—");

    const reviews: UiReview[] = [
      { _id: "r1", repoUrl: "https://github.com/a/one", status: "completed", createdAt: 100, reviewSummary: { status: "APPROVED", confidenceScore: 1 } },
      { _id: "r2", repoUrl: "https://github.com/b/two", status: "failed", createdAt: 200 },
    ];
    expect(filterAndSortReviews(reviews).map((review) => review._id)).toEqual(["r2", "r1"]);
    expect(filterAndSortReviews(reviews, { sort: "oldest" }).map((review) => review._id)).toEqual(["r1", "r2"]);
    expect(filterAndSortReviews(reviews, { status: "failed" })).toHaveLength(1);
    expect(filterAndSortReviews(reviews, { query: "one" })).toHaveLength(1);
    expect(filterAndSortReviews(reviews, { verdict: "APPROVED" })).toHaveLength(1);
  });
});

describe("review comparison and export", () => {
  const baseline: UiReview = {
    _id: "baseline",
    repoUrl: "https://github.com/a/b",
    status: "completed",
    createdAt: 1,
    reviewSummary: { status: "CHANGES_REQUESTED", confidenceScore: 0.7 },
    coverage: {
      repositoryTreeTruncated: false,
      eligibleFiles: 10,
      selectedFiles: 10,
      processedFiles: 10,
      skippedFiles: [],
      truncatedFiles: [],
      coverageRatio: 1,
      maxFiles: 18,
      partial: false,
      limitations: [],
    },
    findings: findings.slice(0, 2),
    executionMetadata: { tokensConsumed: 1000, latencyMs: 2000, agentsInvoked: ["a"], cacheHit: false },
  };
  const candidate: UiReview = {
    ...baseline,
    _id: "candidate",
    reviewSummary: { status: "INCOMPLETE_REVIEW", confidenceScore: 0.6 },
    coverage: { ...baseline.coverage!, processedFiles: 5, coverageRatio: 0.5, partial: true },
    findings,
  };

  it("computes comparison deltas", () => {
    const comparison = compareReviews(baseline, candidate);
    expect(comparison.left.total).toBe(2);
    expect(comparison.right.total).toBe(3);
    expect(comparison.delta.total).toBe(1);
    expect(comparison.delta.critical).toBe(0);
    expect(comparison.delta.medium).toBe(1);
    expect(comparison.delta.coveragePoints).toBe(-50);
  });

  it("builds a JSON export payload with findings and coverage", () => {
    const payload = reviewExportPayload(candidate);
    expect(payload.repository).toBe("https://github.com/a/b");
    expect(payload.verdict).toBe("INCOMPLETE_REVIEW");
    expect(payload.coverage?.partial).toBe(true);
    expect(payload.findings).toHaveLength(3);
    expect(payload.findings[1].evidence?.verified).toBe(true);
  });

  it("builds a safe printable HTML report with the partial review warning", () => {
    const html = buildPrintableReportHtml(candidate);
    expect(html).toContain("Partial review");
    expect(html).toContain("not a complete approval");
    expect(html).toContain("SQL injection in login query");
    expect(html).toContain('class="evidence"');
    expect(escapeHtml("<script>alert('x')</script>")).toBe(
      "&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;",
    );

    const malicious: UiReview = {
      ...candidate,
      repoUrl: "https://github.com/a/<script>alert(1)</script>",
      findings: [{ ...findings[0], description: "<img src=x onerror=alert(1)>" }],
    };
    const safeHtml = buildPrintableReportHtml(malicious);
    expect(safeHtml).not.toContain("<script>alert(1)</script>");
    expect(safeHtml).not.toContain("<img src=x");
  });

  it("reports a clear error when the browser blocks the report window", () => {
    const originalOpen = window.open;
    window.open = (() => null) as typeof window.open;
    try {
      expect(() => openReviewPdf(candidate)).toThrow(/blocked the report window/);
    } finally {
      window.open = originalOpen;
    }
  });
});
