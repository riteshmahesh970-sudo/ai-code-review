export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type Category = "SECURITY" | "PERFORMANCE" | "LOGIC" | "STYLE";
export type ReviewStatus =
  | "pending"
  | "analyzing"
  | "reasoning"
  | "auditing"
  | "completed"
  | "failed";
export type Verdict =
  | "APPROVED"
  | "CHANGES_REQUESTED"
  | "CRITICAL_BLOCKER"
  | "INCOMPLETE_REVIEW";

export const SEVERITIES: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
export const CATEGORIES: Category[] = ["SECURITY", "LOGIC", "PERFORMANCE", "STYLE"];
export const SEVERITY_RANK: Record<Severity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export type Evidence = {
  verified: boolean;
  snippet: string;
  lineStart: number;
  lineEnd: number;
};

export type UiFinding = {
  _id?: string;
  findingId: string;
  severity: Severity;
  filePath: string;
  lineNumber: number;
  category: Category;
  description: string;
  suggestedFix: string;
  evidence?: Evidence;
  sourceAgents?: string[];
};

export type UiAgentRun = {
  _id?: string;
  agent: string;
  role: string;
  status: "pending" | "processing" | "completed" | "failed" | "skipped";
  startedAt?: number;
  completedAt?: number;
  durationMs?: number;
  tokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  findingsCount?: number;
  error?: string;
  order?: number;
};

export type Coverage = {
  repositoryTreeTruncated: boolean;
  eligibleFiles: number;
  selectedFiles: number;
  processedFiles: number;
  skippedFiles: Array<{ path: string; reason: string }>;
  truncatedFiles: string[];
  coverageRatio: number;
  maxFiles: number;
  partial: boolean;
  limitations: string[];
};

export type UiReview = {
  _id: string;
  repoUrl: string;
  status: ReviewStatus;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  errorMessage?: string;
  executionMetadata?: {
    tokensConsumed: number;
    latencyMs: number;
    agentsInvoked: string[];
    cacheHit: boolean;
    inputTokens?: number;
    outputTokens?: number;
    estimatedCostUsd?: number;
    pricingNote?: string;
    failedAgents?: string[];
    model?: string;
  };
  reviewSummary?: {
    status: Verdict;
    confidenceScore: number;
    summary?: string;
  };
  deterministicMetrics?: {
    cyclomaticComplexityDelta: number;
    testCoverageImpact: string;
  };
  coverage?: Coverage;
  findings?: UiFinding[];
  agentRuns?: UiAgentRun[];
};

export function formatDuration(ms: number | undefined | null): string {
  if (ms === undefined || ms === null || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export function formatNumber(value: number | undefined | null): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US");
}

export function formatDateTime(timestamp: number | undefined): string {
  if (!timestamp) return "—";
  return new Date(timestamp).toLocaleString();
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function countFindingsBySeverity(findings: UiFinding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

export function countFindingsByCategory(findings: UiFinding[]): Record<Category, number> {
  const counts: Record<Category, number> = { SECURITY: 0, LOGIC: 0, PERFORMANCE: 0, STYLE: 0 };
  for (const finding of findings) counts[finding.category] += 1;
  return counts;
}

export type FindingFilterOptions = {
  query?: string;
  severity?: Severity | "ALL";
  category?: Category | "ALL";
  sort?: "severity" | "file" | "category";
};

export function filterAndSortFindings(
  findings: UiFinding[],
  options: FindingFilterOptions = {},
): UiFinding[] {
  const query = (options.query ?? "").trim().toLowerCase();
  const severity = options.severity ?? "ALL";
  const category = options.category ?? "ALL";
  const sort = options.sort ?? "severity";

  const filtered = findings.filter((finding) => {
    if (severity !== "ALL" && finding.severity !== severity) return false;
    if (category !== "ALL" && finding.category !== category) return false;
    if (!query) return true;
    return (
      finding.description.toLowerCase().includes(query) ||
      finding.filePath.toLowerCase().includes(query) ||
      finding.suggestedFix.toLowerCase().includes(query) ||
      finding.category.toLowerCase().includes(query) ||
      finding.severity.toLowerCase().includes(query)
    );
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (sort === "file") {
      return (
        a.filePath.localeCompare(b.filePath) ||
        a.lineNumber - b.lineNumber ||
        SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]
      );
    }
    if (sort === "category") {
      return (
        CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) ||
        SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
        a.filePath.localeCompare(b.filePath)
      );
    }
    return (
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      a.filePath.localeCompare(b.filePath) ||
      a.lineNumber - b.lineNumber
    );
  });
  return sorted;
}

export function groupFindingsBySeverity(
  findings: UiFinding[],
): Array<{ severity: Severity; findings: UiFinding[] }> {
  return SEVERITIES.map((severity) => ({
    severity,
    findings: findings.filter((finding) => finding.severity === severity),
  })).filter((group) => group.findings.length > 0);
}

export type ReviewFilterOptions = {
  query?: string;
  status?: ReviewStatus | "ALL";
  verdict?: Verdict | "ALL";
  sort?: "newest" | "oldest" | "status";
};

export function filterAndSortReviews(
  reviews: UiReview[],
  options: ReviewFilterOptions = {},
): UiReview[] {
  const query = (options.query ?? "").trim().toLowerCase();
  const status = options.status ?? "ALL";
  const verdict = options.verdict ?? "ALL";
  const sort = options.sort ?? "newest";

  const filtered = reviews.filter((review) => {
    if (status !== "ALL" && review.status !== status) return false;
    if (verdict !== "ALL" && review.reviewSummary?.status !== verdict) return false;
    if (!query) return true;
    return (
      review.repoUrl.toLowerCase().includes(query) ||
      (review.reviewSummary?.summary ?? "").toLowerCase().includes(query)
    );
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (sort === "oldest") return a.createdAt - b.createdAt;
    if (sort === "status") return a.status.localeCompare(b.status) || b.createdAt - a.createdAt;
    return b.createdAt - a.createdAt;
  });
  return sorted;
}

export type ReviewComparison = {
  baseline: UiReview;
  candidate: UiReview;
  left: { total: number; severity: Record<Severity, number>; coverage: number | null };
  right: { total: number; severity: Record<Severity, number>; coverage: number | null };
  delta: {
    total: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    coveragePoints: number | null;
  };
};

export function compareReviews(baseline: UiReview, candidate: UiReview): ReviewComparison {
  const leftFindings = baseline.findings ?? [];
  const rightFindings = candidate.findings ?? [];
  const leftSeverity = countFindingsBySeverity(leftFindings);
  const rightSeverity = countFindingsBySeverity(rightFindings);
  const leftCoverage = baseline.coverage ? baseline.coverage.coverageRatio * 100 : null;
  const rightCoverage = candidate.coverage ? candidate.coverage.coverageRatio * 100 : null;
  return {
    baseline,
    candidate,
    left: { total: leftFindings.length, severity: leftSeverity, coverage: leftCoverage },
    right: { total: rightFindings.length, severity: rightSeverity, coverage: rightCoverage },
    delta: {
      total: rightFindings.length - leftFindings.length,
      critical: rightSeverity.CRITICAL - leftSeverity.CRITICAL,
      high: rightSeverity.HIGH - leftSeverity.HIGH,
      medium: rightSeverity.MEDIUM - leftSeverity.MEDIUM,
      low: rightSeverity.LOW - leftSeverity.LOW,
      coveragePoints:
        leftCoverage !== null && rightCoverage !== null
          ? Math.round((rightCoverage - leftCoverage) * 10) / 10
          : null,
    },
  };
}

export const VERDICT_META: Record<
  Verdict,
  { label: string; description: string }
> = {
  APPROVED: {
    label: "Approved (complete review)",
    description: "All eligible files were sampled and no high-severity findings were produced.",
  },
  CHANGES_REQUESTED: {
    label: "Changes requested",
    description: "Findings need attention before this code is merged.",
  },
  CRITICAL_BLOCKER: {
    label: "Critical blocker",
    description: "At least one critical finding needs immediate attention.",
  },
  INCOMPLETE_REVIEW: {
    label: "Incomplete review",
    description:
      "Only a subset of eligible files was reviewed, or no supported files were found. This is not an approval.",
  },
};

export function reviewExportPayload(review: UiReview) {
  return {
    exportedAt: new Date().toISOString(),
    reviewId: review._id,
    repository: review.repoUrl,
    status: review.status,
    createdAt: new Date(review.createdAt).toISOString(),
    completedAt: review.completedAt ? new Date(review.completedAt).toISOString() : null,
    verdict: review.reviewSummary?.status ?? null,
    confidenceScore: review.reviewSummary?.confidenceScore ?? null,
    summary: review.reviewSummary?.summary ?? null,
    coverage: review.coverage ?? null,
    executionMetadata: review.executionMetadata ?? null,
    deterministicMetrics: review.deterministicMetrics ?? null,
    agentRuns: (review.agentRuns ?? []).map((run) => ({
      agent: run.agent,
      role: run.role,
      status: run.status,
      durationMs: run.durationMs ?? null,
      tokens: run.tokens ?? null,
      findingsCount: run.findingsCount ?? null,
      error: run.error ?? null,
    })),
    findings: (review.findings ?? []).map((finding) => ({
      findingId: finding.findingId,
      severity: finding.severity,
      category: finding.category,
      filePath: finding.filePath,
      lineNumber: finding.lineNumber,
      description: finding.description,
      suggestedFix: finding.suggestedFix,
      evidence: finding.evidence ?? null,
      sourceAgents: finding.sourceAgents ?? [],
    })),
  };
}
