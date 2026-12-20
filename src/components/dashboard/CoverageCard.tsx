import { AlertTriangle, CheckCircle2, FileText, Info, Scissors, SkipForward } from "lucide-react";
import type { Coverage } from "@/lib/reviewFormat";
import { formatNumber } from "@/lib/reviewFormat";

type CoverageCardProps = {
  coverage: Coverage | undefined | null;
};

export function CoverageCard({ coverage }: CoverageCardProps) {
  if (!coverage) {
    return (
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold">Review coverage</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Coverage is recorded after the repository snapshot is loaded.
        </p>
      </section>
    );
  }

  const percent = Math.round(coverage.coverageRatio * 1000) / 10;
  const stats = [
    { label: "Eligible files", value: coverage.eligibleFiles, icon: FileText },
    { label: "Selected files", value: coverage.selectedFiles, icon: FileText },
    { label: "Processed files", value: coverage.processedFiles, icon: CheckCircle2 },
    { label: "Skipped files", value: coverage.skippedFiles.length, icon: SkipForward },
    { label: "Truncated files", value: coverage.truncatedFiles.length, icon: Scissors },
  ];

  return (
    <section className="rounded-xl border border-border bg-card p-4" aria-label="Review coverage">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Review coverage</h2>
        <span className="font-mono text-xs text-muted-foreground">
          {formatNumber(coverage.processedFiles)} / {formatNumber(coverage.eligibleFiles)} eligible files
          ({percent}%)
        </span>
      </div>

      <div
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.max(0, percent))}
        aria-label="Eligible files processed"
      >
        <div
          className={`h-full rounded-full ${coverage.partial ? "bg-amber-500" : "bg-emerald-500"}`}
          style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
        />
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
            <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {stat.label}
            </dt>
            <dd className="mt-0.5 font-mono text-base font-semibold">{stat.value}</dd>
          </div>
        ))}
      </dl>

      {coverage.partial ? (
        <div className="mt-4 flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">Partial review — this is not a complete approval.</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {coverage.limitations.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="size-4" />
          All eligible files in the repository tree were processed without truncation.
        </div>
      )}

      {coverage.skippedFiles.length > 0 && (
        <details className="mt-3 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none font-medium text-foreground">
            Skipped files ({coverage.skippedFiles.length})
          </summary>
          <ul className="mt-2 space-y-1">
            {coverage.skippedFiles.map((file) => (
              <li key={`${file.path}-${file.reason}`} className="font-mono">
                {file.path} <span className="font-sans text-muted-foreground">— {file.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {coverage.truncatedFiles.length > 0 && (
        <details className="mt-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none font-medium text-foreground">
            Truncated files ({coverage.truncatedFiles.length})
          </summary>
          <ul className="mt-2 space-y-1 font-mono">
            {coverage.truncatedFiles.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
        </details>
      )}

      {coverage.repositoryTreeTruncated && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="size-3.5" /> GitHub returned a truncated tree; counts are a lower bound.
        </p>
      )}
    </section>
  );
}
