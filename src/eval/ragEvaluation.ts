import type { RagEvalCaseResult, RagEvalSummary } from "../../tests/fixtures/ragDocs";

export type EvalChunk = {
  sourcePath: string;
  chunkIndex: number;
  heading: string;
  content: string;
  embedding: number[];
};

export type RagEvaluatorDeps = {
  docs: Array<{ path: string; content: string }>;
  cases: Array<{ id: string; question: string; expectedSource: string; expectedTerms: string[] }>;
  chunk: (content: string, options: { sourcePath: string }) => Array<{
    sourcePath: string;
    chunkIndex: number;
    heading: string;
    content: string;
  }>;
  embed: (text: string) => number[];
  rank: (
    queryEmbedding: number[],
    chunks: EvalChunk[],
    options: { topK: number; minScore: number },
  ) => Array<{ item: EvalChunk; score: number }>;
};

/**
 * Reproducible retrieval evaluation. A case is relevant when the retrieved
 * chunk comes from the expected source and contains at least one expected term.
 */
export function runRetrievalEvaluation(deps: RagEvaluatorDeps): RagEvalSummary {
  const chunks: EvalChunk[] = deps.docs.flatMap((doc) =>
    deps.chunk(doc.content, { sourcePath: doc.path }).map((item) => ({
      ...item,
      embedding: deps.embed(`${item.heading}\n\n${item.content}`),
    })),
  );

  const results: RagEvalCaseResult[] = deps.cases.map((testCase) => {
    const queryEmbedding = deps.embed(testCase.question);
    const ranked = deps.rank(queryEmbedding, chunks, { topK: 5, minScore: 0 });
    const terms = testCase.expectedTerms.map((term) => term.toLowerCase());
    let rank: number | null = null;
    for (let index = 0; index < ranked.length; index += 1) {
      const item = ranked[index].item;
      const content = item.content.toLowerCase();
      const relevant =
        item.sourcePath === testCase.expectedSource && terms.some((term) => content.includes(term));
      if (relevant) {
        rank = index + 1;
        break;
      }
    }
    return {
      id: testCase.id,
      rank,
      reciprocalRank: rank ? 1 / rank : 0,
      hitAt1: rank === 1,
      hitAt3: rank !== null && rank <= 3,
    };
  });

  const count = results.length || 1;
  return {
    caseCount: results.length,
    hitAt1: results.filter((result) => result.hitAt1).length / count,
    hitAt3: results.filter((result) => result.hitAt3).length / count,
    mrr: results.reduce((sum, result) => sum + result.reciprocalRank, 0) / count,
    results,
  };
}
