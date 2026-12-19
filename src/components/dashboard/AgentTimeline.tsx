import { CheckCircle2, Circle, Loader2, MinusCircle, XCircle } from "lucide-react";
import type { UiAgentRun } from "@/lib/reviewFormat";
import { formatDuration, formatNumber } from "@/lib/reviewFormat";

const STATUS_LABEL: Record<UiAgentRun["status"], string> = {
  pending: "Pending",
  processing: "Processing",
  completed: "Completed",
  failed: "Failed",
  skipped: "Skipped",
};

function StatusIcon({ status }: { status: UiAgentRun["status"] }) {
  if (status === "processing") return <Loader2 className="size-4 animate-spin text-blue-500" />;
  if (status === "completed") return <CheckCircle2 className="size-4 text-emerald-500" />;
  if (status === "failed") return <XCircle className="size-4 text-red-500" />;
  if (status === "skipped") return <MinusCircle className="size-4 text-muted-foreground" />;
  return <Circle className="size-4 text-muted-foreground/60" />;
}

export function AgentTimeline({ runs }: { runs: UiAgentRun[] }) {
  if (runs.length === 0) {
    return (
      <section className="rounded-xl border border-border bg-card p-4" aria-label="Agent execution timeline">
        <h2 className="text-sm font-semibold">Agent execution</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          No agent has started yet. Progress appears here as Convex records each real run.
        </p>
      </section>
    );
  }

  const sorted = [...runs].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  return (
    <section className="rounded-xl border border-border bg-card p-4" aria-label="Agent execution timeline">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Agent execution</h2>
        <span className="text-[11px] text-muted-foreground">
          Live status from Convex
        </span>
      </div>
      <ol className="relative space-y-3 border-l border-border pl-4">
        {sorted.map((run) => (
          <li key={run.agent} className="relative">
            <span className="absolute -left-[23px] top-1.5 rounded-full bg-card p-0.5">
              <StatusIcon status={run.status} />
            </span>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">{run.agent}</p>
                <p className="text-xs text-muted-foreground">{run.role}</p>
              </div>
              <span
                className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  run.status === "failed"
                    ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
                    : run.status === "completed"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                      : run.status === "processing"
                        ? "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400"
                        : "border-border bg-muted text-muted-foreground"
                }`}
              >
                {STATUS_LABEL[run.status]}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-[11px] text-muted-foreground">
              {run.durationMs !== undefined && <span>duration {formatDuration(run.durationMs)}</span>}
              {(run.tokens ?? 0) > 0 && <span>tokens {formatNumber(run.tokens)}</span>}
              {run.findingsCount !== undefined && <span>findings {run.findingsCount}</span>}
            </div>
            {run.error && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">Error: {run.error}</p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
