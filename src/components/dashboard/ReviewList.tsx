import { useMemo, useState } from "react";
import { GitBranch, Search } from "lucide-react";
import {
  filterAndSortReviews,
  formatRelativeTime,
  VERDICT_META,
  type ReviewStatus,
  type UiReview,
  type Verdict,
} from "@/lib/reviewFormat";

const STATUS_BADGE: Record<ReviewStatus, string> = {
  pending: "border-border bg-muted text-muted-foreground",
  analyzing: "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400",
  reasoning: "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400",
  auditing: "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400",
  completed: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  failed: "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400",
};

const VERDICT_BADGE: Record<Verdict, string> = {
  APPROVED: "text-emerald-700 dark:text-emerald-400",
  CHANGES_REQUESTED: "text-amber-700 dark:text-amber-400",
  CRITICAL_BLOCKER: "text-red-700 dark:text-red-400",
  INCOMPLETE_REVIEW: "text-amber-700 dark:text-amber-400",
};

type ReviewListProps = {
  reviews: UiReview[];
  onSelect: (reviewId: string) => void;
};

export function ReviewList({ reviews, onSelect }: ReviewListProps) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ReviewStatus | "ALL">("ALL");
  const [verdict, setVerdict] = useState<Verdict | "ALL">("ALL");
  const [sort, setSort] = useState<"newest" | "oldest" | "status">("newest");

  const visible = useMemo(
    () => filterAndSortReviews(reviews, { query, status, verdict, sort }),
    [reviews, query, status, verdict, sort],
  );

  if (reviews.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
        <GitBranch className="mx-auto size-5 text-muted-foreground" />
        <p className="mt-2 text-sm font-medium">No reviews yet</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Paste a public GitHub repository URL above to start your first review.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">
          Review history <span className="text-sm font-normal text-muted-foreground">({reviews.length})</span>
        </h2>
      </div>

      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="relative block">
          <span className="sr-only">Search reviews</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search repository…"
            className="h-9 w-full rounded-lg border border-border bg-card pl-8 pr-3 text-sm outline-none focus:border-foreground/40"
          />
        </label>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as ReviewStatus | "ALL")}
          aria-label="Filter by status"
          className="h-9 rounded-lg border border-border bg-card px-2.5 text-sm outline-none focus:border-foreground/40"
        >
          <option value="ALL">All statuses</option>
          <option value="completed">Completed</option>
          <option value="pending">Pending</option>
          <option value="analyzing">Analyzing</option>
          <option value="reasoning">Reasoning</option>
          <option value="auditing">Auditing</option>
          <option value="failed">Failed</option>
        </select>
        <select
          value={verdict}
          onChange={(event) => setVerdict(event.target.value as Verdict | "ALL")}
          aria-label="Filter by verdict"
          className="h-9 rounded-lg border border-border bg-card px-2.5 text-sm outline-none focus:border-foreground/40"
        >
          <option value="ALL">All verdicts</option>
          {(Object.keys(VERDICT_META) as Verdict[]).map((item) => (
            <option key={item} value={item}>
              {VERDICT_META[item].label}
            </option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(event) => setSort(event.target.value as "newest" | "oldest" | "status")}
          aria-label="Sort reviews"
          className="h-9 rounded-lg border border-border bg-card px-2.5 text-sm outline-none focus:border-foreground/40"
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="status">By status</option>
        </select>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
          No reviews match these filters.
        </p>
      ) : (
        <ul className="space-y-2">
          {visible.map((review) => (
            <li key={review._id}>
              <button
                type="button"
                onClick={() => onSelect(review._id)}
                className="flex w-full items-center gap-3 rounded-xl border border-border bg-card p-3.5 text-left transition-colors hover:bg-muted/40"
              >
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <GitBranch className="size-4 text-muted-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-xs">{review.repoUrl}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                    <span>{formatRelativeTime(review.createdAt)}</span>
                    {review.coverage && (
                      <span>
                        · {review.coverage.processedFiles}/{review.coverage.eligibleFiles} files
                        {review.coverage.partial ? " (partial)" : ""}
                      </span>
                    )}
                    {review.reviewSummary && (
                      <span className={VERDICT_BADGE[review.reviewSummary.status]}>
                        · {VERDICT_META[review.reviewSummary.status].label}
                      </span>
                    )}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${STATUS_BADGE[review.status]}`}
                >
                  {review.status}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
