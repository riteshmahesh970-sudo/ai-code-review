import { describe, expect, it } from "vitest";
import {
  MAX_FILES,
  computeCoverage,
  formatCoveragePercent,
  isSupportedRepositoryFile,
  planFileSelection,
  type RepoTreeEntry,
} from "../../src/convex/lib/coverage";

function makeTree(count: number): RepoTreeEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    path: `src/file${String(index).padStart(3, "0")}.ts`,
    type: "blob",
    size: 100 + index,
  }));
}

describe("file eligibility and selection", () => {
  it("filters ignored directories, lock files and unsupported extensions", () => {
    expect(isSupportedRepositoryFile("src/index.ts")).toBe(true);
    expect(isSupportedRepositoryFile("node_modules/pkg/index.js")).toBe(false);
    expect(isSupportedRepositoryFile("package-lock.json")).toBe(false);
    expect(isSupportedRepositoryFile("dist/app.js")).toBe(false);
    expect(isSupportedRepositoryFile("image.png")).toBe(false);
  });

  it("selects at most 18 eligible files, smallest first, and counts all eligible", () => {
    const tree: RepoTreeEntry[] = [
      ...makeTree(25),
      { path: "node_modules/x/index.js", type: "blob", size: 1 },
      { path: "README.md", type: "tree" },
    ];
    const plan = planFileSelection(tree);
    expect(plan.eligibleCount).toBe(25);
    expect(plan.selected).toHaveLength(MAX_FILES);
    expect(plan.selected).toHaveLength(18);
    expect(plan.unselectedCount).toBe(7);
    expect(plan.cappedByMaxFiles).toBe(true);
    expect(plan.selected[0].size).toBe(100);
    expect(plan.selected[17].size).toBe(117);
  });

  it("handles empty repositories", () => {
    const plan = planFileSelection([]);
    expect(plan.eligibleCount).toBe(0);
    expect(plan.selected).toHaveLength(0);
    expect(plan.cappedByMaxFiles).toBe(false);
  });
});

describe("coverage calculation", () => {
  it("reports accurate partial coverage for a sampled repository", () => {
    const plan = planFileSelection(makeTree(100));
    const outcomes = plan.selected.map((file, index) => ({
      path: file.path,
      status: "processed" as const,
      truncated: index === 0,
    }));
    const coverage = computeCoverage({ plan, outcomes });

    expect(coverage.eligibleFiles).toBe(100);
    expect(coverage.selectedFiles).toBe(18);
    expect(coverage.processedFiles).toBe(18);
    expect(coverage.coverageRatio).toBeCloseTo(0.18, 5);
    expect(coverage.partial).toBe(true);
    expect(coverage.truncatedFiles).toHaveLength(1);
    expect(coverage.limitations.join(" ")).toContain("18 of 100");
    expect(coverage.limitations.join(" ")).toContain("truncated");
  });

  it("marks complete coverage only when every eligible file was processed fully", () => {
    const plan = planFileSelection(makeTree(4));
    const outcomes = plan.selected.map((file) => ({
      path: file.path,
      status: "processed" as const,
      truncated: false,
    }));
    const coverage = computeCoverage({ plan, outcomes });
    expect(coverage.partial).toBe(false);
    expect(coverage.coverageRatio).toBe(1);
    expect(formatCoveragePercent(coverage.coverageRatio)).toBe("100%");
  });

  it("counts skipped and budget-exceeded files and never claims completeness", () => {
    const plan = planFileSelection(makeTree(3));
    const outcomes = [
      { path: plan.selected[0].path, status: "processed" as const },
      { path: plan.selected[1].path, status: "skipped" as const, reason: "Download failed with status 404." },
      { path: plan.selected[2].path, status: "budget-exceeded" as const },
    ];
    const coverage = computeCoverage({ plan, outcomes });
    expect(coverage.processedFiles).toBe(1);
    expect(coverage.skippedFiles).toHaveLength(2);
    expect(coverage.skippedFiles[1].reason).toContain("context size limit");
    expect(coverage.partial).toBe(true);
    expect(coverage.coverageRatio).toBeCloseTo(1 / 3, 5);
  });

  it("treats a truncated GitHub tree as partial", () => {
    const plan = planFileSelection(makeTree(2));
    const outcomes = plan.selected.map((file) => ({ path: file.path, status: "processed" as const }));
    const coverage = computeCoverage({ plan, outcomes, repositoryTreeTruncated: true });
    expect(coverage.partial).toBe(true);
    expect(coverage.limitations.join(" ")).toContain("truncated file tree");
  });

  it("handles empty repositories gracefully", () => {
    const plan = planFileSelection([]);
    const coverage = computeCoverage({ plan, outcomes: [] });
    expect(coverage.eligibleFiles).toBe(0);
    expect(coverage.processedFiles).toBe(0);
    expect(coverage.coverageRatio).toBe(0);
    expect(coverage.partial).toBe(true);
    expect(coverage.limitations[0]).toMatch(/No supported source files/);
  });
});
