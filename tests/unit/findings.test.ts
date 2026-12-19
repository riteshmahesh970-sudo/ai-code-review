import { describe, expect, it } from "vitest";
import { buildSnapshot, normalizeFilePath, verifyEvidence } from "../../src/convex/lib/evidence";
import {
  countBySeverity,
  deriveVerdict,
  verifyAndNormalizeFindings,
} from "../../src/convex/lib/findings";

const snapshot = buildSnapshot([
  {
    path: "src/auth.ts",
    content: [
      "export function login(user: string) {",
      "  const sql = `SELECT * FROM users WHERE name = '${user}'`;",
      "  return db.query(sql);",
      "}",
    ].join("\n"),
  },
  {
    path: "src/cache.ts",
    content: ["const cachedResult = await fetch(url);", "const data = await response.json();"].join("\n"),
  },
]);

function rawFinding(overrides: Record<string, unknown> = {}) {
  return {
    findingId: "SEC-1",
    severity: "HIGH",
    filePath: "src/auth.ts",
    lineNumber: 2,
    category: "SECURITY",
    description: "User input is interpolated into a SQL string.",
    suggestedFix: "Use a parameterized query.",
    ...overrides,
  };
}

describe("evidence verification", () => {
  it("accepts existing files and lines and extracts a snippet from the snapshot", () => {
    const result = verifyEvidence("src/auth.ts", 2, snapshot);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.evidence.verified).toBe(true);
      expect(result.evidence.snippet).toContain("SELECT * FROM users");
      expect(result.evidence.snippet).toContain(">    2 |");
      expect(result.evidence.lineStart).toBe(1);
      expect(result.evidence.lineEnd).toBe(4);
    }
  });

  it("normalizes path prefixes", () => {
    expect(normalizeFilePath("./src/auth.ts")).toBe("src/auth.ts");
    expect(normalizeFilePath("src\\auth.ts")).toBe("src/auth.ts");
  });

  it("rejects nonexistent files, out-of-range lines and non-integer lines", () => {
    expect(verifyEvidence("src/missing.ts", 1, snapshot).ok).toBe(false);
    expect(verifyEvidence("src/auth.ts", 99, snapshot).ok).toBe(false);
    expect(verifyEvidence("src/auth.ts", 0, snapshot).ok).toBe(false);
    expect(verifyEvidence("src/auth.ts", 1.5, snapshot).ok).toBe(false);
  });
});

describe("agent response parsing and deduplication", () => {
  it("rejects malformed agent findings", () => {
    const result = verifyAndNormalizeFindings({
      findings: [
        { severity: "HIGH" },
        { ...rawFinding(), severity: "INVALID" },
        "not an object",
        rawFinding(),
      ],
      snapshot,
    });
    expect(result.findings).toHaveLength(1);
    expect(result.rejected.filter((item) => item.reason.includes("schema"))).toHaveLength(3);
  });

  it("rejects findings that cite missing files or invalid line numbers", () => {
    const result = verifyAndNormalizeFindings({
      findings: [
        rawFinding({ filePath: "src/invented.ts" }),
        rawFinding({ lineNumber: 500 }),
        rawFinding({ lineNumber: -2 }),
        rawFinding(),
      ],
      snapshot,
    });
    expect(result.findings).toHaveLength(1);
    expect(result.unsupportedRemoved).toBe(3);
    expect(result.rejected).toHaveLength(3);
  });

  it("attaches verified evidence and source agents to accepted findings", () => {
    const result = verifyAndNormalizeFindings({
      findings: [rawFinding()],
      snapshot,
      sourceAgents: ["Security_Auditor", "Review_Synthesizer"],
    });
    expect(result.findings[0].evidence.verified).toBe(true);
    expect(result.findings[0].evidence.snippet).toContain("SELECT * FROM users");
    expect(result.findings[0].sourceAgents).toEqual(["Security_Auditor", "Review_Synthesizer"]);
  });

  it("removes exact duplicates and keeps the highest severity", () => {
    const result = verifyAndNormalizeFindings({
      findings: [
        rawFinding({ severity: "LOW", sourceAgents: ["A"] }),
        rawFinding({ severity: "HIGH", description: "Different wording.", sourceAgents: ["B"] }),
        rawFinding({ severity: "CRITICAL", category: "SECURITY", sourceAgents: ["C"] }),
      ],
      snapshot,
    });
    // Two distinct keys? Both third and first/second share file/line/category, so all merge.
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].severity).toBe("CRITICAL");
    expect(result.duplicatesRemoved).toBe(2);
  });

  it("merges near-duplicate descriptions on the same file", () => {
    const snapshotTwoLines = buildSnapshot([
      {
        path: "src/a.ts",
        content: "line one\nline two\nline three\nline four\n",
      },
    ]);
    const base = {
      severity: "HIGH",
      filePath: "src/a.ts",
      category: "LOGIC",
      suggestedFix: "Fix it.",
    };
    const result = verifyAndNormalizeFindings({
      findings: [
        { ...base, findingId: "1", lineNumber: 1, description: "The loop reads one element past the end of the array." },
        { ...base, findingId: "2", lineNumber: 1, description: "The loop reads one element past the end of the array!" },
      ],
      snapshot: snapshotTwoLines,
    });
    expect(result.findings).toHaveLength(1);
    expect(result.duplicatesRemoved).toBe(1);
  });

  it("keeps distinct findings and sorts by severity", () => {
    const result = verifyAndNormalizeFindings({
      findings: [
        rawFinding({ findingId: "low", severity: "LOW", lineNumber: 1 }),
        rawFinding({ findingId: "crit", severity: "CRITICAL", lineNumber: 2 }),
        rawFinding({ findingId: "style", severity: "LOW", category: "STYLE", filePath: "src/cache.ts", lineNumber: 2 }),
      ],
      snapshot,
    });
    expect(result.findings.map((finding) => finding.severity)).toEqual(["CRITICAL", "LOW", "LOW"]);
    expect(countBySeverity(result.findings)).toEqual({ CRITICAL: 1, HIGH: 0, MEDIUM: 0, LOW: 2 });
  });

  it("handles empty outputs", () => {
    const result = verifyAndNormalizeFindings({ findings: [], snapshot });
    expect(result.findings).toEqual([]);
    expect(result.rejected).toEqual([]);
  });
});

describe("coverage-aware verdicts", () => {
  it("derives verdicts from severity and coverage", () => {
    expect(deriveVerdict([{ severity: "CRITICAL" }], { partial: true })).toBe("CRITICAL_BLOCKER");
    expect(deriveVerdict([{ severity: "HIGH" }], { partial: true })).toBe("CHANGES_REQUESTED");
    expect(deriveVerdict([{ severity: "MEDIUM" }], { partial: false })).toBe("CHANGES_REQUESTED");
    expect(deriveVerdict([], { partial: true })).toBe("INCOMPLETE_REVIEW");
    expect(deriveVerdict([{ severity: "LOW" }], { partial: false })).toBe("APPROVED");
    expect(deriveVerdict([], { partial: false })).toBe("APPROVED");
    expect(deriveVerdict([], null)).toBe("APPROVED");
  });

  it("never approves an incomplete review", () => {
    expect(deriveVerdict([], { partial: true })).not.toBe("APPROVED");
  });
});
