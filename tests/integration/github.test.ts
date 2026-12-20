import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_FILE_BYTES } from "../../src/convex/lib/coverage";
import {
  fetchRawFile,
  fetchRepositoryTree,
  loadRepositorySnapshot,
} from "../../src/convex/lib/repository";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GITHUB_TOKEN;
});

describe("mocked GitHub API integration", () => {
  it("loads repository metadata, tree and raw files into a verified snapshot", async () => {
    process.env.GITHUB_TOKEN = "test-github-token";
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://api.github.com/repos/acme/demo") {
        return jsonResponse({ default_branch: "main" });
      }
      if (url === "https://api.github.com/repos/acme/demo/git/trees/main?recursive=1") {
        return jsonResponse({
          truncated: false,
          tree: [{ path: "src/app.ts", type: "blob", size: 24 }],
        });
      }
      if (url === "https://raw.githubusercontent.com/acme/demo/main/src/app.ts") {
        return new Response("const answer = 42;\nexport default answer;\n", {
          status: 200,
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadRepositorySnapshot("https://github.com/acme/demo");

    expect(result.selectedPaths).toEqual(["src/app.ts"]);
    expect(result.coverage.processedFiles).toBe(1);
    expect(result.coverage.partial).toBe(false);
    expect(result.snapshot.context).toContain("const answer = 42;");
    for (const call of fetchMock.mock.calls) {
      const requestInit = (call as unknown as [RequestInfo | URL, RequestInit])[1];
      const headers = requestInit.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer test-github-token");
      expect(headers["User-Agent"]).toBe("Auditflow-AI-Code-Reviewer");
    }
  });

  it("maps GitHub 404 and rate-limit responses to clear errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ message: "Not Found" }, 404)),
    );
    await expect(
      fetchRepositoryTree("https://github.com/acme/missing"),
    ).rejects.toThrow("GitHub repository was not found or is private.");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ message: "rate limited" }, 403)),
    );
    await expect(
      fetchRepositoryTree("https://github.com/acme/limited"),
    ).rejects.toThrow(/GitHub API rate limit reached/);
  });

  it("rejects an oversized raw file from Content-Length before reading the body", async () => {
    let pulls = 0;
    const oversizedStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(1024));
        if (pulls > 20) controller.close();
      },
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://api.github.com/repos/acme/big") {
        return jsonResponse({ default_branch: "main" });
      }
      if (url === "https://api.github.com/repos/acme/big/git/trees/main?recursive=1") {
        return jsonResponse({
          truncated: false,
          tree: [{ path: "src/huge.ts", type: "blob", size: MAX_FILE_BYTES + 1000 }],
        });
      }
      if (
        url === "https://raw.githubusercontent.com/acme/big/main/src/huge.ts"
      ) {
        return new Response(oversizedStream, {
          status: 200,
          headers: { "content-length": String(MAX_FILE_BYTES + 1000) },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadRepositorySnapshot("https://github.com/acme/big");

    expect(result.coverage.processedFiles).toBe(0);
    expect(result.coverage.partial).toBe(true);
    expect(result.coverage.skippedFiles).toHaveLength(1);
    expect(result.coverage.skippedFiles[0].reason).toMatch(/size limit/);
    // The 20-chunk stream is cancelled before it is buffered (at most a small
    // prefetch window may be pulled by the Response implementation).
    expect(pulls).toBeLessThan(5);

    // Direct fetchRawFile calls also reject oversized responses.
    const rawFetch = vi.fn(async () =>
      new Response("ignored", {
        status: 200,
        headers: { "content-length": String(MAX_FILE_BYTES + 1) },
      }),
    );
    vi.stubGlobal("fetch", rawFetch);
    await expect(
      fetchRawFile({ owner: "acme", repo: "big", branch: "main" }, "src/huge.ts"),
    ).rejects.toThrow(/size limit/);
  });

  it("stops reading a streamed file once the byte limit is exceeded", async () => {
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(64));
        if (pulls >= 100) controller.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(stream, { status: 200 })),
    );

    await expect(
      fetchRawFile(
        { owner: "acme", repo: "big", branch: "main" },
        "src/huge.ts",
        { maxBytes: 128 },
      ),
    ).rejects.toThrow(/size limit/);
    // Only a few chunks are pulled; the rest of the 100-chunk body is never read.
    expect(pulls).toBeLessThan(10);
  });
});
