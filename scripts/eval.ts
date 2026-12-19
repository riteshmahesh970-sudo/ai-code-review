import { mkdirSync, writeFileSync } from "node:fs";
import { runRetrievalEvaluation } from "../src/eval/ragEvaluation";
import { RAG_DOCS, RAG_EVAL_CASES } from "../tests/fixtures/ragDocs";
import { chunkMarkdown, lexicalEmbedding, rankChunks } from "../src/convex/lib/rag";

const summary = runRetrievalEvaluation({
  docs: RAG_DOCS,
  cases: RAG_EVAL_CASES,
  chunk: (content, options) => chunkMarkdown(content, options),
  embed: (text) => lexicalEmbedding(text, 256),
  rank: (queryEmbedding, chunks, options) => rankChunks(queryEmbedding, chunks, options),
});

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
console.log("RAG retrieval evaluation (deterministic lexical embedding)");
console.log(`Cases: ${summary.caseCount}`);
console.log(`Hit@1: ${percent(summary.hitAt1)}`);
console.log(`Hit@3: ${percent(summary.hitAt3)}`);
console.log(`MRR: ${summary.mrr.toFixed(3)}`);
for (const result of summary.results) {
  console.log(`  ${result.id}: rank=${result.rank ?? "miss"}`);
}

mkdirSync("docs", { recursive: true });
writeFileSync(
  "docs/rag-eval-results.json",
  `${JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      method: "Deterministic hashed lexical embeddings (256 dims) over markdown chunks; not Gemini embeddings.",
      chunking: { maxChars: 900, overlap: 120 },
      summary,
    },
    null,
    2,
  )}\n`,
);
console.log("Wrote docs/rag-eval-results.json");
