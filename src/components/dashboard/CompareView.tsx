import { ArrowRightLeft, GitCompare } from "lucide-react";
import {
  compareReviews,
  formatDuration,
  formatRelativeTime,
  VERDICT_META,
  type UiReview,
} from "@/lib/reviewFormat";

type CompareViewProps = {
  reviews: UiReview[];
  baselineId: string | null;
  candidateId: string | null;
  baseline: UiReview | null | undefined;
  candidate: UiReview | null | undefined;
  onSelectBaseline: (id: string | null) => void;
  onSelectCandidate: (id: string | null) => void;
};

function DeltaValue({ value, invertGood = true }: { value: number; invertGood?: boolean }) {
  if (value === 0) return <span className="text-muted-foreground">0</span>;
  const good = invertGood ? value < 0 : value > 0;
  return (
    <span className={good ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>
      {value > 0 ? "+" : ""}
      {value}
    </span>
  );
}

export function CompareView({
  reviews,
  baselineId,
  candidateId,
  baseline,
  candidate,
  onSelectBaseline,
  onSelectCandidate,
}: CompareViewProps) {
  const completed = reviews.filter((review) => review.status === "completed" || review.status === "failed");

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Compare reviews</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Compare stored findings, coverage, and execution metrics between two reviews of the same or different repositories.
        </p>
      </header>

      {completed.length < 2 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
          <GitCompare className="mx-auto size-5 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">Two completed reviews are needed</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Run reviews on your repository before and after a change to compare them here.
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Baseline review</span>
              <select
                value={baselineId ?? ""}
                onChange={(event) => onSelectBaseline(event.target.value || null)}
                className="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-sm outline-none focus:border-foreground/40"
              >
                <option value="">Select a review…</option>
                {completed.map((review) => (
                  <option key={review._id} value={review._id}>
                    {review.repoUrl} — {formatRelativeTime(review.createdAt)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Candidate review</span>
              <select
                value={candidateId ?? ""}
                onChange={(event) => onSelectCandidate(event.target.value || null)}
                className="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-sm outline-none focus:border-foreground/40"
              >
                <option value="">Select a review…</option>
                {completed.map((review) => (
                  <option key={review._id} value={review._id}>
                    {review.repoUrl} — {formatRelativeTime(review.createdAt)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!baselineId || !candidateId ? (
            <p className="rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
              Select two reviews to see a comparison.
            </p>
          ) : !baseline || !candidate ? (
            <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
              Loading review details…
            </p>
          ) : (
            <ComparisonTable baseline={baseline} candidate={candidate} />
          )}
        </>
      )}
    </div>
  );
}

function ComparisonTable({ baseline, candidate }: { baseline: UiReview; candidate: UiReview }) {
  const comparison = compareReviews(baseline, candidate);
  const rows: Array<{ label: string; left: string; right: string; delta: React.ReactNode }> = [
    {
      label: "Verdict",
      left: baseline.reviewSummary ? VERDICT_META[baseline.reviewSummary.status].label : "—",
      right: candidate.reviewSummary ? VERDICT_META[candidate.reviewSummary.status].label : "—",
      delta: <ArrowRightLeft className="size-3.5 text-muted-foreground" />,
    },
    {
      label: "Total findings",
      left: String(comparison.left.total),
      right: String(comparison.right.total),
      delta: <DeltaValue value={comparison.delta.total} />,
    },
    {
      label: "Critical",
      left: String(comparison.left.severity.CRITICAL),
      right: String(comparison.right.severity.CRITICAL),
      delta: <DeltaValue value={comparison.delta.critical} />,
    },
    {
      label: "High",
      left: String(comparison.left.severity.HIGH),
      right: String(comparison.right.severity.HIGH),
      delta: <DeltaValue value={comparison.delta.high} />,
    },
    {
      label: "Medium",
      left: String(comparison.left.severity.MEDIUM),
      right: String(comparison.right.severity.MEDIUM),
      delta: <DeltaValue value={comparison.delta.medium} />,
    },
    {
      label: "Low",
      left: String(comparison.left.severity.LOW),
      right: String(comparison.right.severity.LOW),
      delta: <DeltaValue value={comparison.delta.low} />,
    },
    {
      label: "Coverage",
      left: comparison.left.coverage !== null ? `${comparison.left.coverage.toFixed(1)}%` : "—",
      right: comparison.right.coverage !== null ? `${comparison.right.coverage.toFixed(1)}%` : "—",
      delta:
        comparison.delta.coveragePoints !== null ? (
          <span className="text-muted-foreground">
            {comparison.delta.coveragePoints > 0 ? "+" : ""}
            {comparison.delta.coveragePoints} pts
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      label: "Execution time",
      left: formatDuration(baseline.executionMetadata?.latencyMs),
      right: formatDuration(candidate.executionMetadata?.latencyMs),
      delta: <span className="text-muted-foreground">—</span>,
    },
    {
      label: "Tokens",
      left: baseline.executionMetadata ? baseline.executionMetadata.tokensConsumed.toLocaleString("en-US") : "—",
      right: candidate.executionMetadata ? candidate.executionMetadata.tokensConsumed.toLocaleString("en-US") : "—",
      delta: <span className="text-muted-foreground">—</span>,
    },
  ];

  return (
    <section className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted-foreground">
            <th className="px-4 py-2.5 font-medium">Metric</th>
            <th className="px-4 py-2.5 font-medium">Baseline</th>
            <th className="px-4 py-2.5 font-medium">Candidate</th>
            <th className="px-4 py-2.5 font-medium">Delta</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-b border-border/60 last:border-0">
              <td className="px-4 py-2.5 text-muted-foreground">{row.label}</td>
              <td className="px-4 py-2.5">{row.left}</td>
              <td className="px-4 py-2.5">{row.right}</td>
              <td className="px-4 py-2.5 font-mono text-xs">{row.delta}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">
        Deltas compare stored findings and coverage. They are not a code diff and can differ when the sampled file set differs.
      </p>
    </section>
  );
}
