import { useState } from "react";
import { useAction, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { BookOpen, FileText, Loader2, MessageSquareText, Send } from "lucide-react";

type Citation = { sourcePath: string; chunkIndex: number; quote: string };
type SourceRef = { sourcePath: string; chunkIndex: number; heading: string };

type AssistantResult = {
  answered: boolean;
  answer: string;
  citations: Citation[];
  declineReason?: string;
  confidence?: number;
  sources?: SourceRef[];
  documentId?: Id<"documents">;
};

export function AssistantView() {
  const documents = useQuery(api.documents.listDocuments) ?? [];
  const ingest = useAction(api.documents.ingestFromRepo);
  const ask = useAction(api.documents.ask);

  const [repoUrl, setRepoUrl] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState("");
  const [selectedDoc, setSelectedDoc] = useState<string>("");
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState("");
  const [result, setResult] = useState<AssistantResult | null>(null);

  const readyDocuments = documents.filter((doc) => doc.status === "ready");
  const activeDocumentId = selectedDoc || readyDocuments[0]?._id || "";

  const handleIngest = async () => {
    const value = repoUrl.trim();
    if (!value || ingesting) return;
    setIngestError("");
    setIngesting(true);
    try {
      const response = await ingest({ repoUrl: value });
      setRepoUrl("");
      setSelectedDoc(response.documentId);
    } catch (error) {
      setIngestError(error instanceof Error ? error.message : "Documentation indexing failed.");
    } finally {
      setIngesting(false);
    }
  };

  const handleAsk = async () => {
    const value = question.trim();
    if (value.length < 3 || asking) return;
    setAskError("");
    setResult(null);
    setAsking(true);
    try {
      const response = (await ask({
        question: value,
        ...(activeDocumentId ? { documentId: activeDocumentId as Id<"documents"> } : {}),
      })) as AssistantResult;
      setResult(response);
    } catch (error) {
      setAskError(error instanceof Error ? error.message : "The assistant could not answer.");
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Documentation assistant</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Index README and architecture documentation from a GitHub repository, then ask questions. Answers cite the retrieved chunks and are declined when the documentation does not contain the answer.
        </p>
      </header>

      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <BookOpen className="size-4" />
          Index documentation
        </h2>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            value={repoUrl}
            onChange={(event) => setRepoUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void handleIngest();
            }}
            placeholder="https://github.com/owner/repository"
            disabled={ingesting}
            className="h-10 flex-1 rounded-lg border border-border bg-background px-3 font-mono text-sm outline-none focus:border-foreground/40 disabled:opacity-60"
            aria-label="Repository URL to index"
          />
          <button
            type="button"
            onClick={() => void handleIngest()}
            disabled={!repoUrl.trim() || ingesting}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {ingesting ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />}
            {ingesting ? "Indexing…" : "Index docs"}
          </button>
        </div>
        {ingestError && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{ingestError}</p>}
        <p className="mt-2 text-[11px] text-muted-foreground">
          Reads README, docs/ markdown, and architecture files. Chunks are embedded with Gemini and stored per user in Convex.
        </p>

        {documents.length > 0 && (
          <div className="mt-4 border-t border-border pt-3">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Indexed documentation ({documents.length})
            </p>
            <ul className="space-y-1.5">
              {documents.map((doc) => (
                <li key={doc._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs">{doc.title}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {doc.status === "ready"
                        ? `${doc.chunkCount} chunks · ${doc.sourcePaths.join(", ")}`
                        : doc.status === "failed"
                          ? doc.errorMessage ?? "Indexing failed."
                          : `${doc.status}…`}
                    </p>
                  </div>
                  {doc.status === "ready" && (
                    <button
                      type="button"
                      onClick={() => setSelectedDoc(doc._id)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                        activeDocumentId === doc._id
                          ? "border-foreground/30 bg-foreground text-background"
                          : "border-border bg-card hover:bg-muted"
                      }`}
                    >
                      {activeDocumentId === doc._id ? "Selected" : "Use this"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <MessageSquareText className="size-4" />
          Ask a question
        </h2>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void handleAsk();
            }}
            placeholder="How does authentication work in this project?"
            disabled={asking || readyDocuments.length === 0}
            className="h-10 flex-1 rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-foreground/40 disabled:opacity-60"
            aria-label="Documentation question"
          />
          <button
            type="button"
            onClick={() => void handleAsk()}
            disabled={question.trim().length < 3 || asking || readyDocuments.length === 0}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {asking ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            {asking ? "Searching…" : "Ask"}
          </button>
        </div>
        {readyDocuments.length === 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Index a repository’s documentation first to enable questions.
          </p>
        )}
        {askError && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{askError}</p>}

        {result && (
          <div className="mt-4 border-t border-border pt-4">
            {result.answered ? (
              <>
                <p className="whitespace-pre-wrap text-sm leading-relaxed">{result.answer}</p>
                {result.citations.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Citations
                    </p>
                    <ul className="space-y-1.5">
                      {result.citations.map((citation) => (
                        <li
                          key={`${citation.sourcePath}-${citation.chunkIndex}`}
                          className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs"
                        >
                          <code className="font-mono">
                            {citation.sourcePath} · chunk #{citation.chunkIndex}
                          </code>
                          {citation.quote && (
                            <p className="mt-1 text-muted-foreground">“{citation.quote}”</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-300">
                <p className="font-medium">Answer declined</p>
                <p className="mt-1 text-xs">{result.answer}</p>
                {result.declineReason && (
                  <p className="mt-1 text-[11px] opacity-80">Reason: {result.declineReason}</p>
                )}
              </div>
            )}
            {result.sources && result.sources.length > 0 && (
              <p className="mt-3 text-[11px] text-muted-foreground">
                Retrieved chunks:{" "}
                {result.sources
                  .map((source) => `${source.sourcePath}#${source.chunkIndex}`)
                  .join(", ")}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
