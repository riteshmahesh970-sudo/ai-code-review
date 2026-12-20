export const MAX_FILES = 18;
export const MAX_FILE_CHARS = 8000;
export const MAX_CONTEXT_CHARS = 90000;
export const MAX_FILE_BYTES = 150_000;

export type RepoTreeEntry = { path: string; type: string; size?: number };

export type SkippedFile = { path: string; reason: string };

export type CoverageReport = {
  repositoryTreeTruncated: boolean;
  eligibleFiles: number;
  selectedFiles: number;
  processedFiles: number;
  skippedFiles: SkippedFile[];
  truncatedFiles: string[];
  coverageRatio: number;
  maxFiles: number;
  partial: boolean;
  limitations: string[];
};

const IGNORED_PATH =
  /(^|\/)(node_modules|dist|build|coverage|\.git|vendor|\.next|\.cache)(\/|$)|\.(lock|map|min\.js|min\.css)$|-lock\.(json|yaml)$|^bun\.lockb?$/i;
const SUPPORTED_FILE =
  /\.(ts|tsx|js|jsx|mjs|cjs|py|java|go|rs|rb|php|c|cpp|h|hpp|cs|swift|kt|kts|sql|vue|svelte|json|yaml|yml|md)$/i;

export function isSupportedRepositoryFile(path: string): boolean {
  return !IGNORED_PATH.test(path) && SUPPORTED_FILE.test(path) && !path.split("/").some((part) => part.startsWith(".") && part !== ".github");
}

export type SelectionPlan = {
  eligibleCount: number;
  eligiblePaths: string[];
  selected: RepoTreeEntry[];
  unselectedCount: number;
  cappedByMaxFiles: boolean;
};

/**
 * Selects the smallest eligible files first, up to maxFiles, matching the
 * original Auditflow selection heuristic. Coverage is computed against the
 * number of eligible files, not the sample size.
 */
export function planFileSelection(
  tree: RepoTreeEntry[],
  maxFiles: number = MAX_FILES,
): SelectionPlan {
  const eligible = tree
    .filter((entry) => entry.type === "blob" && isSupportedRepositoryFile(entry.path))
    .sort((a, b) => (a.size ?? 0) - (b.size ?? 0) || a.path.localeCompare(b.path));
  const safeMax = Math.max(0, Math.floor(maxFiles));
  const selected = eligible.slice(0, safeMax);
  return {
    eligibleCount: eligible.length,
    eligiblePaths: eligible.map((entry) => entry.path),
    selected,
    unselectedCount: eligible.length - selected.length,
    cappedByMaxFiles: eligible.length > safeMax,
  };
}

export type LoadedFileOutcome = {
  path: string;
  status: "processed" | "skipped" | "budget-exceeded";
  truncated?: boolean;
  reason?: string;
};

export function computeCoverage(input: {
  plan: SelectionPlan;
  outcomes: LoadedFileOutcome[];
  repositoryTreeTruncated?: boolean;
  maxFiles?: number;
}): CoverageReport {
  const { plan, outcomes } = input;
  const treeTruncated = Boolean(input.repositoryTreeTruncated);
  const processed = outcomes.filter((item) => item.status === "processed");
  const skippedFiles: SkippedFile[] = outcomes
    .filter((item) => item.status !== "processed")
    .map((item) => ({
      path: item.path,
      reason:
        item.reason ??
        (item.status === "budget-exceeded"
          ? "Skipped because the review context size limit was reached."
          : "File could not be read."),
    }));
  const truncatedFiles = processed.filter((item) => item.truncated).map((item) => item.path);

  const eligibleFiles = plan.eligibleCount;
  const selectedFiles = plan.selected.length;
  const processedFiles = processed.length;
  const coverageRatio = eligibleFiles > 0 ? processedFiles / eligibleFiles : 0;

  const limitations: string[] = [];
  if (eligibleFiles === 0) {
    limitations.push("No supported source files were found in the repository.");
  }
  if (plan.cappedByMaxFiles) {
    limitations.push(
      `Only ${selectedFiles} of ${eligibleFiles} eligible files were selected (limit: ${input.maxFiles ?? MAX_FILES}).`,
    );
  }
  if (skippedFiles.length > 0) {
    limitations.push(`${skippedFiles.length} selected file(s) were skipped during loading.`);
  }
  if (truncatedFiles.length > 0) {
    limitations.push(
      `${truncatedFiles.length} file(s) were truncated at ${MAX_FILE_CHARS.toLocaleString()} characters.`,
    );
  }
  if (treeTruncated) {
    limitations.push("GitHub returned a truncated file tree; the eligible file count is a lower bound.");
  }

  const complete =
    eligibleFiles > 0 &&
    !plan.cappedByMaxFiles &&
    !treeTruncated &&
    skippedFiles.length === 0 &&
    truncatedFiles.length === 0 &&
    processedFiles === eligibleFiles;

  return {
    repositoryTreeTruncated: treeTruncated,
    eligibleFiles,
    selectedFiles,
    processedFiles,
    skippedFiles,
    truncatedFiles,
    coverageRatio,
    maxFiles: input.maxFiles ?? MAX_FILES,
    partial: !complete,
    limitations,
  };
}

export function formatCoveragePercent(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return "0%";
  if (ratio >= 1) return "100%";
  return `${Math.max(0.1, ratio * 100).toFixed(1)}%`;
}
