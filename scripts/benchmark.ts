import { mkdirSync, writeFileSync } from "node:fs";
import { runBenchmark } from "../src/eval/benchmark";
import { BENCHMARK_CASES } from "../tests/fixtures/benchmarkCases";

const summary = runBenchmark(BENCHMARK_CASES);
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

console.log("Auditflow deterministic post-processing benchmark");
console.log(`Cases: ${summary.caseCount}`);
console.log(`True findings retained: ${summary.trueRetained}/${summary.caseCount} (${percent(summary.retentionRate)})`);
console.log(`Precision: ${percent(summary.precision)} · Recall: ${percent(summary.recall)} · F1: ${percent(summary.f1)}`);
console.log(`Duplicates removed: ${summary.duplicatesRemoved}/${summary.duplicatesExpected} (${percent(summary.duplicateRemovalRate)})`);
console.log(`Unsupported findings rejected: ${summary.unsupportedRejected}/${summary.unsupportedExpected} (${percent(summary.unsupportedRejectionRate)})`);
console.log(`Invalid schema rejected: ${summary.invalidRejected}/${summary.invalidExpected}`);
console.log(`Evidence verified: ${summary.evidenceVerified}/${summary.caseCount}`);
console.log(`Evidence matches source line: ${summary.evidenceMatchesSourceLine}/${summary.caseCount}`);
for (const category of summary.byCategory) {
  console.log(
    `  ${category.category}: cases=${category.cases} trueRetained=${category.trueRetained} unsupportedRejected=${category.unsupportedRejected} duplicatesRemoved=${category.duplicatesRemoved}`,
  );
}

mkdirSync("docs", { recursive: true });
writeFileSync(
  "docs/benchmark-results.json",
  `${JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      method:
        "Synthetic raw agent findings passed through verifyAndNormalizeFindings (Zod validation, snapshot evidence verification, deduplication). Does not score the language model.",
      summary: { ...summary, cases: summary.cases },
    },
    null,
    2,
  )}\n`,
);
console.log("Wrote docs/benchmark-results.json");
