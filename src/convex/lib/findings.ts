import {
  rawFindingSchema,
  type RawFinding,
  type Severity,
  type Verdict,
} from "./schemas";
import { normalizeFilePath, verifyEvidence, type Evidence, type RepositorySnapshot } from "./evidence";
import type { CoverageReport } from "./coverage";

export type VerifiedFinding = {
  findingId: string;
  severity: Severity;
  filePath: string;
  lineNumber: number;
  category: RawFinding["category"];
  description: string;
  suggestedFix: string;
  evidence: Evidence;
  sourceAgents: string[];
  confidence?: number;
};

export type RejectedFinding = {
  reason: string;
  filePath?: string;
  lineNumber?: number;
};

const SEVERITY_RANK: Record<Severity, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };

export function severityRank(severity: Severity): number {
  return SEVERITY_RANK[severity];
}

function tokens(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((token) => token.length > 2),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

export function dedupeKey(finding: Pick<RawFinding, "filePath" | "lineNumber" | "category">): string {
  return `${normalizeFilePath(finding.filePath)}:${Math.round(finding.lineNumber)}:${finding.category}`;
}

/**
 * Deterministic post-processing of raw model findings:
 * 1. Validate each finding with Zod.
 * 2. Verify that the referenced file and line exist in the snapshot.
 * 3. Attach an evidence snippet taken from the actual snapshot.
 * 4. Remove duplicates and near-duplicates.
 * 5. Sort by severity and cap the result.
 */
export function verifyAndNormalizeFindings(input: {
  findings: unknown[];
  snapshot: RepositorySnapshot;
  sourceAgents?: string[];
  maxFindings?: number;
}): {
  findings: VerifiedFinding[];
  rejected: RejectedFinding[];
  duplicatesRemoved: number;
  unsupportedRemoved: number;
} {
  const maxFindings = input.maxFindings ?? 50;
  const accepted: VerifiedFinding[] = [];
  const rejected: RejectedFinding[] = [];
  let duplicatesRemoved = 0;
  let unsupportedRemoved = 0;

  for (const item of input.findings) {
    const parsed = rawFindingSchema.safeParse(item);
    if (!parsed.success) {
      rejected.push({ reason: "Finding did not match the required schema." });
      continue;
    }
    const raw = parsed.data;
    const evidence = verifyEvidence(raw.filePath, Math.round(raw.lineNumber), input.snapshot);
    if (!evidence.ok) {
      unsupportedRemoved += 1;
      rejected.push({
        reason: evidence.reason,
        filePath: raw.filePath,
        lineNumber: raw.lineNumber,
      });
      continue;
    }

    const normalized: VerifiedFinding = {
      findingId: raw.findingId || `${raw.category}-${normalizeFilePath(raw.filePath)}-${Math.round(raw.lineNumber)}`,
      severity: raw.severity,
      filePath: normalizeFilePath(raw.filePath),
      lineNumber: Math.round(raw.lineNumber),
      category: raw.category,
      description: raw.description.trim(),
      suggestedFix: raw.suggestedFix.trim(),
      evidence: evidence.evidence,
      sourceAgents: [...(input.sourceAgents ?? [])],
    };

    const key = dedupeKey(normalized);
    const duplicateIndex = accepted.findIndex((existing) => {
      if (dedupeKey(existing) === key) return true;
      if (normalizeFilePath(existing.filePath) !== normalized.filePath) return false;
      if (existing.lineNumber !== normalized.lineNumber) return false;
      return jaccard(tokens(existing.description), tokens(normalized.description)) >= 0.85;
    });

    if (duplicateIndex >= 0) {
      duplicatesRemoved += 1;
      const existing = accepted[duplicateIndex];
      const mergedAgents = Array.from(new Set([...existing.sourceAgents, ...normalized.sourceAgents]));
      if (severityRank(normalized.severity) > severityRank(existing.severity)) {
        accepted[duplicateIndex] = { ...normalized, sourceAgents: mergedAgents };
      } else {
        accepted[duplicateIndex] = { ...existing, sourceAgents: mergedAgents };
      }
      continue;
    }

    accepted.push(normalized);
  }

  accepted.sort(
    (a, b) =>
      severityRank(b.severity) - severityRank(a.severity) ||
      a.filePath.localeCompare(b.filePath) ||
      a.lineNumber - b.lineNumber,
  );

  return {
    findings: accepted.slice(0, maxFindings),
    rejected,
    duplicatesRemoved,
    unsupportedRemoved,
  };
}

/**
 * Coverage-aware verdict:
 * - CRITICAL or HIGH findings always drive the verdict.
 * - An incomplete sample is never reported as APPROVED.
 */
export function deriveVerdict(
  findings: Array<{ severity: Severity }>,
  coverage: Pick<CoverageReport, "partial"> | null | undefined,
): Verdict {
  const hasCritical = findings.some((finding) => finding.severity === "CRITICAL");
  const hasHigh = findings.some((finding) => finding.severity === "HIGH");
  if (hasCritical) return "CRITICAL_BLOCKER";
  if (hasHigh) return "CHANGES_REQUESTED";
  if (coverage?.partial) return "INCOMPLETE_REVIEW";
  const hasMedium = findings.some((finding) => finding.severity === "MEDIUM");
  return hasMedium ? "CHANGES_REQUESTED" : "APPROVED";
}

export function countBySeverity(findings: Array<{ severity: Severity }>): Record<Severity, number> {
  const counts: Record<Severity, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

export function countByCategory<T extends string>(
  findings: Array<{ category: T }>,
  categories: readonly T[],
): Record<T, number> {
  const counts = Object.fromEntries(categories.map((category) => [category, 0])) as Record<T, number>;
  for (const finding of findings) counts[finding.category] = (counts[finding.category] ?? 0) + 1;
  return counts;
}
