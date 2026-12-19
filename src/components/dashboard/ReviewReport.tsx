import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  FileJson,
  Loader2,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { AgentTimeline } from "./AgentTimeline";
import { CoverageCard } from "./CoverageCard";
import { FindingsPanel } from "./FindingsPanel";
import { downloadReviewJson, openReviewPdf } from "@/lib/export";
import {
  VERDICT_META,
  formatDateTime,
  formatDuration,
  formatNumber,
  type UiReview,
  type Verdict,
} from "@/lib/reviewFormat";

const VERDICT_STYLE: Record<Verdict, string> = {
  APPROVED: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  CHANGES_REQUESTED: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  CRITICAL_BLOCKER: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400",
  INCOMPLETE_REVIEW: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
};

function VerdictIcon({ verdict }: { verdict: Verdict }) {
  if (verdict === "APPROVED") return <CheckCircle2 className="size-4" />;
  if (verdict === "CRITICAL_BLOCKER") return <XCircle className="size-4" />;
  return <AlertTriangle className="size-4" />;
}

type ReviewReportProps = {
  review: UiReview;
  onBack: () => void;
  onRetry: (repoUrl: string) => void;
  isRetrying?: boolean;
};

export function ReviewReport({ review, onBack, onRetry, isRetrying = false }: ReviewReportProps) {
  const [exportError, setExportError] = useState("");

  const findings = review.findings ?? [];
  const verdict = review.reviewSummary?.status;
  const inProgress = review.status !== "completed" && review.status !== "failed";
  const meta = review.executionMetadata;

  const handleJson = () => {
    setExportError("");
    try {
      downloadReviewJson(review);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "JSON export failed.");
    }
  };

  const handlePdf = () => {
    setExportError("");
    try {
      openReviewPdf(review);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "PDF export failed.");
    }
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" />
        Back to reviews
      </button>

      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="break-all font-mono text-xs text-muted-foreground">{review.repoUrl}</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">Review report</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Started {formatDateTime(review.createdAt)}
            {review.completedAt ? ` · Finished ${formatDateTime(review.completedAt)}` : ""}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {verdict && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${VERDICT_STYLE[verdict]}`}
              >
                <VerdictIcon verdict={verdict} />
                {VERDICT_META[verdict].label}
              </span>
            )}
            {inProgress && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-2.5 py-1 text-xs font-medium text-blue-600 dark:text-blue-400">
                <Loader2 className="size-3.5 animate-spin" />
                {review.status}
              </span>
            )}
            {review.status === "failed" && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400">
                <XCircle className="size-3.5" />
                Failed
              </span>
            )}
            {review.reviewSummary && (
              <span className="text-xs text-muted-foreground">
                {Math.round(review.reviewSummary.confidenceScore * 100)}% model confidence
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted"
          >
            <FileJson className="size-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={handlePdf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted"
          >
            <Download className="size-3.5" />
            Export PDF
          </button>
          {(review.status === "failed" || review.status === "completed") && (
            <button
              type="button"
              onClick={() => onRetry(review.repoUrl)}
              disabled={isRetrying}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${isRetrying ? "animate-spin" : ""}`} />
              Re-run review
            </button>
          )}
        </div>
      </header>

      {exportError && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
          {exportError}
        </p>
      )}

      {review.reviewSummary?.summary && (
        <section className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Summary
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {review.reviewSummary.summary}
          </p>
        </section>
      )}

      {review.status === "failed" && (
        <section className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
          <p className="font-medium">The review failed.</p>
          <p className="mt-1 text-xs">
            {review.errorMessage ?? "No error detail was stored. Check Convex logs and environment variables."}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Verify GEMINI_API_KEY and GitHub access, then use “Re-run review”.
          </p>
        </section>
      )}

      {inProgress && (
        <section className="flex items-center gap-2.5 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm text-blue-700 dark:text-blue-300">
          <Loader2 className="size-4 animate-spin" />
          <span>
            Review is running. The review ID exists now; progress and results update live.
          </span>
        </section>
      )}

      {meta && (
        <section className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Execution metrics">
          <div className="rounded-xl border border-border bg-card p-3">
            <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Clock className="size-3" /> Execution time
            </p>
            <p className="mt-1 font-mono text-lg font-semibold">{formatDuration(meta.latencyMs)}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Tokens consumed
            </p>
            <p className="mt-1 font-mono text-lg font-semibold">{formatNumber(meta.tokensConsumed)}</p>
            {meta.inputTokens !== undefined && meta.outputTokens !== undefined && (
              <p className="text-[10px] text-muted-foreground">
                {formatNumber(meta.inputTokens)} in · {formatNumber(meta.outputTokens)} out
              </p>
            )}
          </div>
          <div className="rounded-xl border border-border bg-card p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Agents invoked
            </p>
            <p className="mt-1 font-mono text-lg font-semibold">{meta.agentsInvoked.length}</p>
            {meta.model && <p className="text-[10px] text-muted-foreground">{meta.model}</p>}
          </div>
          {meta.estimatedCostUsd !== undefined ? (
            <div className="rounded-xl border border-border bg-card p-3" title={meta.pricingNote}>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Estimated API cost
              </p>
              <p className="mt-1 font-mono text-lg font-semibold">
                ${meta.estimatedCostUsd.toFixed(4)}
              </p>
              <p className="text-[10px] text-muted-foreground">Operator-configured prices</p>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Estimated API cost
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Not shown: no verified pricing configured.
              </p>
            </div>
          )}
        </section>
      )}

      {meta?.failedAgents && meta.failedAgents.length > 0 && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          Some agents failed and were skipped: {meta.failedAgents.join(", ")}. Results may be less complete.
        </p>
      )}

      <AgentTimeline runs={review.agentRuns ?? []} />

      <CoverageCard coverage={review.coverage} />

      {review.reviewSummary && review.coverage?.partial && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          {VERDICT_META.INCOMPLETE_REVIEW.description}
        </p>
      )}

      <FindingsPanel findings={findings} />

      {review.deterministicMetrics && (
        <section className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
          <p className="text-[10px] font-semibold uppercase tracking-wider">Deterministic metrics</p>
          <p className="mt-1.5">{review.deterministicMetrics.testCoverageImpact}</p>
          <p className="mt-1">
            Cyclomatic complexity delta: {review.deterministicMetrics.cyclomaticComplexityDelta}
          </p>
        </section>
      )}
    </div>
  );
}
