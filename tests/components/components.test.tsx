import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CoverageCard } from "@/components/dashboard/CoverageCard";
import { FindingsPanel } from "@/components/dashboard/FindingsPanel";
import { AgentTimeline } from "@/components/dashboard/AgentTimeline";
import { ReviewList } from "@/components/dashboard/ReviewList";
import { CompareView } from "@/components/dashboard/CompareView";
import type { Coverage, UiFinding, UiReview } from "@/lib/reviewFormat";

const partialCoverage: Coverage = {
  repositoryTreeTruncated: false,
  eligibleFiles: 42,
  selectedFiles: 18,
  processedFiles: 17,
  skippedFiles: [{ path: "src/big.ts", reason: "Download failed with status 404." }],
  truncatedFiles: ["src/big2.ts"],
  coverageRatio: 17 / 42,
  maxFiles: 18,
  partial: true,
  limitations: [
    "Only 18 of 42 eligible files were selected (limit: 18).",
    "1 selected file(s) were skipped during loading.",
    "1 file(s) were truncated at 8,000 characters.",
  ],
};

const findings: UiFinding[] = [
  {
    _id: "f1",
    findingId: "SEC-1",
    severity: "CRITICAL",
    category: "SECURITY",
    filePath: "src/api/users.ts",
    lineNumber: 42,
    description: "SQL injection in user lookup.",
    suggestedFix: "Use a parameterized query.",
    evidence: { verified: true, snippet: ">   42 | SELECT * FROM users", lineStart: 40, lineEnd: 44 },
    sourceAgents: ["Security_Auditor"],
  },
  {
    _id: "f2",
    findingId: "PERF-1",
    severity: "MEDIUM",
    category: "PERFORMANCE",
    filePath: "src/worker.ts",
    lineNumber: 10,
    description: "Repeated database call inside loop.",
    suggestedFix: "Batch the calls.",
  },
];

describe("CoverageCard", () => {
  it("displays eligible, selected, processed, skipped and truncated counts", () => {
    render(<CoverageCard coverage={partialCoverage} />);
    expect(screen.getByText("Eligible files")).toBeInTheDocument();
    expect(screen.getByText("Selected files")).toBeInTheDocument();
    expect(screen.getByText("Processed files")).toBeInTheDocument();
    expect(screen.getByText("Skipped files")).toBeInTheDocument();
    expect(screen.getByText("Truncated files")).toBeInTheDocument();
    expect(screen.getByText(/17 \/ 42 eligible files/)).toBeInTheDocument();
    expect(screen.getByText(/Partial review — this is not a complete approval/)).toBeInTheDocument();
    expect(screen.getByText(/src\/big\.ts/)).toBeInTheDocument();
  });

  it("shows success text only for complete coverage", () => {
    render(
      <CoverageCard
        coverage={{
          ...partialCoverage,
          eligibleFiles: 5,
          selectedFiles: 5,
          processedFiles: 5,
          skippedFiles: [],
          truncatedFiles: [],
          coverageRatio: 1,
          partial: false,
          limitations: [],
        }}
      />,
    );
    expect(screen.getByText(/All eligible files in the repository tree were processed/)).toBeInTheDocument();
    expect(screen.queryByText(/not a complete approval/)).not.toBeInTheDocument();
  });
});

describe("FindingsPanel", () => {
  it("groups findings by severity and expands evidence and fix", () => {
    render(<FindingsPanel findings={findings} />);
    expect(screen.getByText("CRITICAL (1)")).toBeInTheDocument();
    expect(screen.getByText("MEDIUM (1)")).toBeInTheDocument();
    expect(screen.getByText("SQL injection in user lookup.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /SQL injection in user lookup/i }));
    expect(screen.getByText(/SELECT \* FROM users/)).toBeInTheDocument();
    expect(screen.getByText("Use a parameterized query.")).toBeInTheDocument();
    expect(screen.getByText(/Reported by: Security_Auditor/)).toBeInTheDocument();
  });

  it("filters findings with search and severity controls", () => {
    render(<FindingsPanel findings={findings} />);
    fireEvent.change(screen.getByPlaceholderText(/Search findings/), { target: { value: "loop" } });
    expect(screen.getByText("Repeated database call inside loop.")).toBeInTheDocument();
    expect(screen.queryByText("SQL injection in user lookup.")).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Search findings/), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Filter by severity"), { target: { value: "CRITICAL" } });
    expect(screen.getByText("SQL injection in user lookup.")).toBeInTheDocument();
    expect(screen.queryByText("Repeated database call inside loop.")).not.toBeInTheDocument();
  });

  it("shows a meaningful empty state", () => {
    render(<FindingsPanel findings={[]} />);
    expect(screen.getByText(/No findings were recorded/)).toBeInTheDocument();
  });
});

describe("AgentTimeline", () => {
  it("shows real run statuses, durations and token counts", () => {
    render(
      <AgentTimeline
        runs={[
          { agent: "Security_Auditor", role: "Security review", status: "completed", durationMs: 1234, tokens: 500, findingsCount: 2, order: 0 },
          { agent: "Logic_Reasoner", role: "Correctness review", status: "processing", order: 1 },
          { agent: "Performance_Reviewer", role: "Performance review", status: "failed", error: "Model response failed validation.", order: 2 },
          { agent: "Review_Synthesizer", role: "Synthesis", status: "pending", order: 3 },
        ]}
      />,
    );
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Processing")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText(/duration 1\.2s/)).toBeInTheDocument();
    expect(screen.getByText(/tokens 500/)).toBeInTheDocument();
    expect(screen.getByText(/Model response failed validation/)).toBeInTheDocument();
  });

  it("shows a waiting state before runs exist", () => {
    render(<AgentTimeline runs={[]} />);
    expect(screen.getByText(/No agent has started yet/)).toBeInTheDocument();
  });
});

function makeReview(id: string, createdAt: number, overrides: Partial<UiReview> = {}): UiReview {
  return {
    _id: id,
    repoUrl: `https://github.com/acme/${id}`,
    status: "completed",
    createdAt,
    reviewSummary: { status: "APPROVED", confidenceScore: 0.9 },
    coverage: {
      repositoryTreeTruncated: false,
      eligibleFiles: 5,
      selectedFiles: 5,
      processedFiles: 5,
      skippedFiles: [],
      truncatedFiles: [],
      coverageRatio: 1,
      maxFiles: 18,
      partial: false,
      limitations: [],
    },
    findings: [],
    ...overrides,
  };
}

describe("ReviewList", () => {
  it("shows an empty state when there are no reviews", () => {
    render(<ReviewList reviews={[]} onSelect={() => {}} />);
    expect(screen.getByText("No reviews yet")).toBeInTheDocument();
  });

  it("renders reviews and filters by search text", () => {
    const reviews = [makeReview("older", 100), makeReview("newer", 200)];
    const onSelect = vi.fn();
    render(<ReviewList reviews={reviews} onSelect={onSelect} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("https://github.com/acme/newer");

    fireEvent.change(screen.getByPlaceholderText(/Search repository/), { target: { value: "older" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: /acme\/older/ }));
    expect(onSelect).toHaveBeenCalledWith("older");
  });
});

describe("CompareView", () => {
  it("requires two completed reviews", () => {
    render(
      <CompareView
        reviews={[makeReview("r1", 100)]}
        baselineId={null}
        candidateId={null}
        baseline={null}
        candidate={null}
        onSelectBaseline={() => {}}
        onSelectCandidate={() => {}}
      />,
    );
    expect(screen.getByText(/Two completed reviews are needed/)).toBeInTheDocument();
  });

  it("renders comparison metrics for two selected reviews", () => {
    const baseline = makeReview("base", 100, {
      findings: [findings[0]],
      executionMetadata: { tokensConsumed: 1000, latencyMs: 3000, agentsInvoked: ["a"], cacheHit: false },
    });
    const candidate = makeReview("cand", 200, {
      findings: [findings[1]],
      reviewSummary: { status: "INCOMPLETE_REVIEW", confidenceScore: 0.5 },
      coverage: { ...baseline.coverage!, processedFiles: 3, coverageRatio: 0.6, partial: true },
    });
    render(
      <CompareView
        reviews={[baseline, candidate]}
        baselineId="base"
        candidateId="cand"
        baseline={baseline}
        candidate={candidate}
        onSelectBaseline={() => {}}
        onSelectCandidate={() => {}}
      />,
    );
    expect(screen.getByText("Total findings")).toBeInTheDocument();
    expect(screen.getByText("Coverage")).toBeInTheDocument();
    expect(screen.getByText("Incomplete review", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/Deltas compare stored findings and coverage/)).toBeInTheDocument();
  });
});
