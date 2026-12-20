import {
  MAX_CONTEXT_CHARS,
  MAX_FILES,
  MAX_FILE_BYTES,
  MAX_FILE_CHARS,
  computeCoverage,
  planFileSelection,
  type CoverageReport,
  type LoadedFileOutcome,
  type RepoTreeEntry,
  type SelectionPlan,
} from "./coverage";
import { buildSnapshot } from "./evidence";
import {
  fetchWithRetry,
  FileSizeLimitError,
  HttpError,
  readJsonSafely,
  readResponseTextWithLimit,
} from "./http";
import { parseGitHubRepoUrl } from "./schemas";

export function githubHeaders(token: string | undefined, accept = "application/vnd.github+json") {
  return {
    Accept: accept,
    "User-Agent": "Auditflow-AI-Code-Reviewer",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function githubFetchJson<T>(url: string, token: string | undefined): Promise<T> {
  let response: Response;
  try {
    response = await fetchWithRetry(
      url,
      { headers: githubHeaders(token) },
      { timeoutMs: 20_000, retries: 2, baseDelayMs: 400, maxDelayMs: 4_000 },
    );
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.status === 404) {
        throw new Error("GitHub repository was not found or is private.");
      }
      if (error.status === 403 || error.status === 429) {
        throw new Error(
          "GitHub API rate limit reached. Add GITHUB_TOKEN in Convex environment variables and try again.",
        );
      }
      throw new Error(error.message);
    }
    throw error;
  }
  return readJsonSafely<T>(response);
}

export type RepositoryTree = {
  owner: string;
  repo: string;
  branch: string;
  truncated: boolean;
  tree: RepoTreeEntry[];
};

export async function fetchRepositoryTree(repoUrl: string): Promise<RepositoryTree> {
  const coords = parseGitHubRepoUrl(repoUrl);
  if (!coords) {
    throw new Error("Only public https://github.com/owner/repository URLs are supported.");
  }
  const { owner, repo } = coords;
  const token = process.env.GITHUB_TOKEN;
  const metadata = await githubFetchJson<{ default_branch: string }>(
    `https://api.github.com/repos/${owner}/${repo}`,
    token,
  );
  const branch = metadata.default_branch;
  const tree = await githubFetchJson<{ truncated?: boolean; tree: RepoTreeEntry[] }>(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    token,
  );
  return { owner, repo, branch, truncated: Boolean(tree.truncated), tree: tree.tree ?? [] };
}

export async function fetchRawFile(
  repo: Pick<RepositoryTree, "owner" | "repo" | "branch">,
  path: string,
  options: { timeoutMs?: number; retries?: number; maxBytes?: number } = {},
): Promise<string> {
  const token = process.env.GITHUB_TOKEN;
  const rawUrl = `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${encodeURIComponent(
    repo.branch,
  )}/${path.split("/").map(encodeURIComponent).join("/")}`;
  const response = await fetchWithRetry(
    rawUrl,
    { headers: githubHeaders(token, "text/plain") },
    {
      timeoutMs: options.timeoutMs ?? 15_000,
      retries: options.retries ?? 1,
      baseDelayMs: 300,
      maxDelayMs: 2_000,
    },
  );
  // Enforce the byte limit while reading, before the body is buffered.
  return readResponseTextWithLimit(response, options.maxBytes ?? MAX_FILE_BYTES);
}

export type RepositoryLoadResult = {
  snapshot: ReturnType<typeof buildSnapshot>;
  coverage: CoverageReport;
  selectedPaths: string[];
};

/**
 * Loads up to MAX_FILES eligible source files and returns a snapshot plus an
 * accurate coverage report. Repository contents are treated as untrusted data.
 */
export async function loadRepositorySnapshot(repoUrl: string): Promise<RepositoryLoadResult> {
  const repository = await fetchRepositoryTree(repoUrl);
  const plan: SelectionPlan = planFileSelection(repository.tree, MAX_FILES);
  const coverageFor = (outcomes: LoadedFileOutcome[]) =>
    computeCoverage({
      plan,
      outcomes,
      repositoryTreeTruncated: repository.truncated,
      maxFiles: MAX_FILES,
    });

  if (plan.eligibleCount === 0) {
    return {
      snapshot: buildSnapshot([]),
      coverage: coverageFor([]),
      selectedPaths: [],
    };
  }

  const fetched = await Promise.all(
    plan.selected.map(async (file) => {
      try {
        const text = await fetchRawFile(repository, file.path);
        if (!text.trim()) {
          return { path: file.path, ok: false as const, reason: "File is empty." };
        }
        return { path: file.path, ok: true as const, text };
      } catch (error) {
        const reason =
          error instanceof FileSizeLimitError
            ? `File exceeds the ${MAX_FILE_BYTES.toLocaleString()}-byte size limit.`
            : error instanceof HttpError
              ? `Download failed with status ${error.status || "network error"}.`
              : "Download failed.";
        return { path: file.path, ok: false as const, reason };
      }
    }),
  );

  const outcomes: LoadedFileOutcome[] = [];
  const loadedFiles: Array<{ path: string; content: string; truncated: boolean }> = [];
  let contextLength = 0;

  for (const result of fetched) {
    if (!result.ok) {
      outcomes.push({ path: result.path, status: "skipped", reason: result.reason });
      continue;
    }
    const truncated = result.text.length > MAX_FILE_CHARS;
    const content = truncated ? result.text.slice(0, MAX_FILE_CHARS) : result.text;
    const numbered = content
      .split("\n")
      .map((line, index) => `${index + 1}: ${line}`)
      .join("\n");
    const block = `\n===== ${result.path} =====\n${numbered}\n`;
    if (contextLength + block.length > MAX_CONTEXT_CHARS) {
      outcomes.push({
        path: result.path,
        status: "budget-exceeded",
        reason: "Skipped because the review context size limit was reached.",
      });
      continue;
    }
    contextLength += block.length;
    loadedFiles.push({ path: result.path, content, truncated });
    outcomes.push({ path: result.path, status: "processed", truncated });
  }

  return {
    snapshot: buildSnapshot(loadedFiles),
    coverage: coverageFor(outcomes),
    selectedPaths: plan.selected.map((file) => file.path),
  };
}
