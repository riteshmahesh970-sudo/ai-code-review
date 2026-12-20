import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Search, ShieldAlert } from "lucide-react";
import {
  CATEGORIES,
  SEVERITIES,
  filterAndSortFindings,
  groupFindingsBySeverity,
  countFindingsBySeverity,
  type Category,
  type Severity,
  type UiFinding,
} from "@/lib/reviewFormat";

const SEVERITY_BADGE: Record<Severity, string> = {
  CRITICAL: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400",
  HIGH: "border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-400",
  MEDIUM: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  LOW: "border-border bg-muted text-muted-foreground",
};

function FindingCard({ finding }: { finding: UiFinding }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="overflow-hidden rounded-xl border border-border bg-card">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40"
      >
        <span
          className={`mt-0.5 shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${SEVERITY_BADGE[finding.severity]}`}
        >
          {finding.severity}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium leading-snug">{finding.description}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono">
              {finding.filePath}:{finding.lineNumber}
            </code>
            <span className="rounded border border-border px-1.5 py-0.5 uppercase tracking-wide">
              {finding.category}
            </span>
            {finding.evidence?.verified && (
              <span className="text-emerald-700 dark:text-emerald-400">Evidence verified</span>
            )}
          </span>
        </span>
        {open ? (
          <ChevronUp className="mt-1 size-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronDown className="mt-1 size-4 shrink-0 text-muted-foreground" />
        )}
      </button>
      {open && (
        <div className="space-y-3 border-t border-border bg-muted/20 px-4 py-3.5">
          {finding.evidence ? (
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Evidence from repository snapshot (lines {finding.evidence.lineStart}–{finding.evidence.lineEnd})
              </p>
              <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] leading-5">
                {finding.evidence.snippet}
              </pre>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              No verified evidence snippet is stored for this finding.
            </p>
          )}
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Suggested fix
            </p>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
              {finding.suggestedFix}
            </p>
          </div>
          {finding.sourceAgents && finding.sourceAgents.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Reported by: {finding.sourceAgents.join(", ")}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

type FindingsPanelProps = {
  findings: UiFinding[];
  isLoading?: boolean;
};

export function FindingsPanel({ findings, isLoading = false }: FindingsPanelProps) {
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState<Severity | "ALL">("ALL");
  const [category, setCategory] = useState<Category | "ALL">("ALL");
  const [sort, setSort] = useState<"severity" | "file" | "category">("severity");

  const visible = useMemo(
    () => filterAndSortFindings(findings, { query, severity, category, sort }),
    [findings, query, severity, category, sort],
  );
  const severityCounts = useMemo(() => countFindingsBySeverity(findings), [findings]);

  if (isLoading) {
    return (
      <section className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
        Loading findings…
      </section>
    );
  }

  return (
    <section aria-label="Findings">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">
          Findings <span className="text-sm font-normal text-muted-foreground">({findings.length})</span>
        </h2>
        <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
          {SEVERITIES.map((item) => (
            <span key={item} className="rounded-md border border-border bg-card px-2 py-0.5 font-mono">
              {item} {severityCounts[item]}
            </span>
          ))}
        </div>
      </div>

      {findings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
          <p className="text-sm font-medium">No findings were recorded.</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            The agents did not return any finding that passed schema and evidence verification.
            This does not replace manual review, especially when coverage is partial.
          </p>
        </div>
      ) : (
        <>
          <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className="relative block sm:col-span-2 lg:col-span-1">
              <span className="sr-only">Search findings</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search findings…"
                className="h-9 w-full rounded-lg border border-border bg-card pl-8 pr-3 text-sm outline-none focus:border-foreground/40"
              />
            </label>
            <label className="block">
              <span className="sr-only">Filter by severity</span>
              <select
                value={severity}
                onChange={(event) => setSeverity(event.target.value as Severity | "ALL")}
                className="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-sm outline-none focus:border-foreground/40"
              >
                <option value="ALL">All severities</option>
                {SEVERITIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">Filter by category</span>
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value as Category | "ALL")}
                className="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-sm outline-none focus:border-foreground/40"
              >
                <option value="ALL">All categories</option>
                {CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">Sort findings</span>
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as "severity" | "file" | "category")}
                className="h-9 w-full rounded-lg border border-border bg-card px-2.5 text-sm outline-none focus:border-foreground/40"
              >
                <option value="severity">Group by severity</option>
                <option value="category">Group by category</option>
                <option value="file">Sort by file</option>
              </select>
            </label>
          </div>

          {visible.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
              <ShieldAlert className="size-5" />
              No findings match the current search and filters.
            </div>
          ) : sort === "severity" ? (
            <div className="space-y-5">
              {groupFindingsBySeverity(visible).map((group) => (
                <div key={group.severity}>
                  <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {group.severity} ({group.findings.length})
                  </h3>
                  <div className="space-y-2">
                    {group.findings.map((finding) => (
                      <FindingCard key={finding._id ?? finding.findingId} finding={finding} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : sort === "category" ? (
            <div className="space-y-5">
              {CATEGORIES.map((item) => {
                const group = visible.filter((finding) => finding.category === item);
                if (group.length === 0) return null;
                return (
                  <div key={item}>
                    <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {item} ({group.length})
                    </h3>
                    <div className="space-y-2">
                      {group.map((finding) => (
                        <FindingCard key={finding._id ?? finding.findingId} finding={finding} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              {visible.map((finding) => (
                <FindingCard key={finding._id ?? finding.findingId} finding={finding} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
