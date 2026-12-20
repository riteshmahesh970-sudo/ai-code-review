import { useCallback, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuth } from "@/hooks/use-auth";
import { useNavigate } from "react-router";
import { Loader2, Play } from "lucide-react";
import { MobileMenuButton, Sidebar, type DashboardView } from "@/components/dashboard/Sidebar";
import { ReviewList } from "@/components/dashboard/ReviewList";
import { ReviewReport } from "@/components/dashboard/ReviewReport";
import { CompareView } from "@/components/dashboard/CompareView";
import { AssistantView } from "@/components/dashboard/AssistantView";
import type { UiReview } from "@/lib/reviewFormat";

export default function Dashboard() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const createReview = useMutation(api.reviews.create);
  const runReview = useAction(api.aiReview.run);

  const reviews = (useQuery(api.reviews.listByUser) ?? []) as unknown as UiReview[];
  const [view, setView] = useState<DashboardView>("reviews");
  const [selectedReviewId, setSelectedReviewId] = useState<Id<"reviews"> | null>(null);
  const [compareBaselineId, setCompareBaselineId] = useState<Id<"reviews"> | null>(null);
  const [compareCandidateId, setCompareCandidateId] = useState<Id<"reviews"> | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [repoUrl, setRepoUrl] = useState("");
  const [starting, setStarting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState("");

  const selectedData = useQuery(
    api.reviews.get,
    selectedReviewId ? { reviewId: selectedReviewId } : "skip",
  ) as unknown as UiReview | null | undefined;

  const baselineData = useQuery(
    api.reviews.get,
    compareBaselineId ? { reviewId: compareBaselineId } : "skip",
  ) as unknown as UiReview | null | undefined;
  const candidateData = useQuery(
    api.reviews.get,
    compareCandidateId ? { reviewId: compareCandidateId } : "skip",
  ) as unknown as UiReview | null | undefined;

  const startReview = useCallback(
    async (rawUrl: string, mode: "new" | "retry" = "new") => {
      const value = rawUrl.trim();
      if (!value) return;
      if (mode === "new" ? starting : retrying) return;
      setError("");
      if (mode === "new") setStarting(true);
      else setRetrying(true);

      let reviewId: Id<"reviews">;
      try {
        // Creating the review first makes the id available before processing finishes.
        reviewId = await createReview({ repoUrl: value });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not create the review.");
        if (mode === "new") setStarting(false);
        else setRetrying(false);
        return;
      }

      if (mode === "new") {
        setRepoUrl("");
        setStarting(false);
      } else {
        setRetrying(false);
      }
      setView("reviews");
      setSelectedReviewId(reviewId);

      // The action is idempotent: an already processed or in-progress review is not run twice.
      void runReview({ reviewId }).catch((err) => {
        setError(err instanceof Error ? err.message : "Review failed.");
      });
    },
    [createReview, retrying, runReview, starting],
  );

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  const handleSelectView = (next: DashboardView) => {
    setView(next);
    setMobileOpen(false);
    if (next === "reviews") setSelectedReviewId(null);
  };

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <Sidebar
        view={view}
        onSelectView={handleSelectView}
        userLabel={user?.name ?? user?.email ?? "User"}
        onSignOut={() => void handleSignOut()}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-background/90 px-4 py-3 backdrop-blur md:hidden">
          <MobileMenuButton onClick={() => setMobileOpen(true)} />
          <span className="text-sm font-semibold">Auditflow</span>
        </header>

        <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {view === "reviews" && (
            <>
              {selectedReviewId ? (
                selectedData ? (
                  <ReviewReport
                    review={selectedData}
                    onBack={() => setSelectedReviewId(null)}
                    onRetry={(url) => void startReview(url, "retry")}
                    isRetrying={retrying}
                  />
                ) : (
                  <div className="space-y-4">
                    <div className="h-24 animate-pulse rounded-xl border border-border bg-card" />
                    <p className="text-center text-xs text-muted-foreground">Loading review…</p>
                  </div>
                )
              ) : (
                <div className="space-y-7">
                  <header>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      AI code review
                    </p>
                    <h1 className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-3xl">
                      Review a repository with specialist agents
                    </h1>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                      Security, logic, and performance agents review a sample of up to 18 supported files in parallel. A synthesis pass removes duplicate and unsupported findings, and every finding is checked against the repository snapshot.
                    </p>
                  </header>

                  <section className="rounded-xl border border-border bg-card p-4">
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        value={repoUrl}
                        onChange={(event) => setRepoUrl(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") void startReview(repoUrl);
                        }}
                        placeholder="https://github.com/owner/repository"
                        disabled={starting}
                        aria-label="GitHub repository URL"
                        className="h-10 flex-1 rounded-lg border border-border bg-background px-3 font-mono text-sm outline-none focus:border-foreground/40 disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => void startReview(repoUrl)}
                        disabled={!repoUrl.trim() || starting}
                        className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {starting ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Play className="size-4" />
                        )}
                        {starting ? "Starting…" : "Start review"}
                      </button>
                    </div>
                    {error && (
                      <p className="mt-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                        {error}
                      </p>
                    )}
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      Public GitHub repositories are supported. Reviews sample up to 18 eligible files and report coverage explicitly. Server-side credentials are never sent to the browser.
                    </p>
                  </section>

                  <ReviewList
                    reviews={reviews}
                    onSelect={(id) => setSelectedReviewId(id as Id<"reviews">)}
                  />
                </div>
              )}
            </>
          )}

          {view === "compare" && (
            <CompareView
              reviews={reviews}
              baselineId={compareBaselineId}
              candidateId={compareCandidateId}
              baseline={baselineData}
              candidate={candidateData}
              onSelectBaseline={(id) => setCompareBaselineId(id as Id<"reviews"> | null)}
              onSelectCandidate={(id) => setCompareCandidateId(id as Id<"reviews"> | null)}
            />
          )}

          {view === "assistant" && <AssistantView />}
        </main>
      </div>
    </div>
  );
}
