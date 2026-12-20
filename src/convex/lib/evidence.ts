export type SnapshotFile = {
  path: string;
  content: string;
  lines: string[];
  truncated: boolean;
};

export type RepositorySnapshot = {
  files: Map<string, SnapshotFile>;
  context: string;
  totalLines: number;
};

export type Evidence = {
  verified: boolean;
  snippet: string;
  lineStart: number;
  lineEnd: number;
};

export function normalizeFilePath(path: string): string {
  return path
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");
}

export function numberLines(content: string): string[] {
  return content.replace(/\r\n?/g, "\n").split("\n");
}

export function buildSnapshot(
  files: Array<{ path: string; content: string; truncated?: boolean }>,
): RepositorySnapshot {
  const map = new Map<string, SnapshotFile>();
  let context = "";
  let totalLines = 0;
  for (const file of files) {
    const path = normalizeFilePath(file.path);
    const lines = numberLines(file.content);
    totalLines += lines.length;
    const numbered = lines.map((line, index) => `${index + 1}: ${line}`).join("\n");
    context += `\n===== ${path} =====\n${numbered}\n`;
    map.set(path, { path, content: file.content, lines, truncated: Boolean(file.truncated) });
  }
  return { files: map, context, totalLines };
}

/**
 * Checks that a referenced file and line exist in the loaded snapshot and
 * extracts a short supporting snippet from the actual repository content.
 * Never trusts model-reported evidence text.
 */
export function verifyEvidence(
  filePath: string,
  lineNumber: number,
  snapshot: RepositorySnapshot,
  contextLines = 2,
): { ok: true; evidence: Evidence } | { ok: false; reason: string } {
  const path = normalizeFilePath(filePath);
  const file = snapshot.files.get(path);
  if (!file) {
    return { ok: false, reason: `File "${path}" is not part of the reviewed snapshot.` };
  }
  if (!Number.isFinite(lineNumber) || !Number.isInteger(lineNumber)) {
    return { ok: false, reason: "Line number is not an integer." };
  }
  if (lineNumber < 1 || lineNumber > file.lines.length) {
    const suffix = file.truncated ? " (file was truncated in the snapshot)" : "";
    return {
      ok: false,
      reason: `Line ${lineNumber} is outside the loaded range for "${path}" (1-${file.lines.length})${suffix}.`,
    };
  }
  const start = Math.max(1, lineNumber - contextLines);
  const end = Math.min(file.lines.length, lineNumber + contextLines);
  const snippetLines: string[] = [];
  for (let line = start; line <= end; line += 1) {
    const prefix = line === lineNumber ? ">" : " ";
    snippetLines.push(`${prefix} ${String(line).padStart(4, " ")} | ${file.lines[line - 1]}`);
  }
  return {
    ok: true,
    evidence: {
      verified: true,
      snippet: snippetLines.join("\n"),
      lineStart: start,
      lineEnd: end,
    },
  };
}
