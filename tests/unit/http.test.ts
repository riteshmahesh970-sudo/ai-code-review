import { describe, expect, it, vi } from "vitest";
import { HttpError, computeBackoffDelay, fetchWithRetry } from "../../src/convex/lib/http";
import { sanitizeErrorMessage, simpleHash } from "../../src/convex/lib/sanitize";

function response(status: number, body = "{}") {
  return new Response(body, { status });
}

describe("exponential backoff", () => {
  it("doubles the delay and caps it at the maximum", () => {
    expect(computeBackoffDelay(1, 100, 400, 0, () => 0.5)).toBe(100);
    expect(computeBackoffDelay(2, 100, 400, 0, () => 0.5)).toBe(200);
    expect(computeBackoffDelay(3, 100, 400, 0, () => 0.5)).toBe(400);
    expect(computeBackoffDelay(5, 100, 400, 0, () => 0.5)).toBe(400);
  });

  it("applies jitter within bounds", () => {
    const low = computeBackoffDelay(1, 100, 1000, 0.2, () => 0);
    const high = computeBackoffDelay(1, 100, 1000, 0.2, () => 1);
    expect(low).toBe(80);
    expect(high).toBe(120);
  });
});

describe("fetchWithRetry", () => {
  it("returns successful responses without retrying", async () => {
    const fetchImpl = vi.fn(async () => response(200, "ok"));
    const result = await fetchWithRetry("https://example.test", {}, { fetchImpl, retries: 2 });
    expect(result.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries 5xx responses and succeeds on a later attempt", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      return calls < 3 ? response(503) : response(200, "ok");
    });
    const sleeps: number[] = [];
    const result = await fetchWithRetry(
      "https://example.test",
      {},
      {
        fetchImpl,
        retries: 3,
        baseDelayMs: 100,
        jitter: 0,
        sleepImpl: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    expect(result.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([100, 200]);
  });

  it("fails immediately on non-retryable 4xx responses", async () => {
    const fetchImpl = vi.fn(async () => response(401));
    const sleepImpl = vi.fn(async () => {});
    await expect(
      fetchWithRetry("https://example.test", {}, { fetchImpl, retries: 2, sleepImpl }),
    ).rejects.toMatchObject({ status: 401, retryable: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleepImpl).not.toHaveBeenCalled();
  });

  it("retries 429 responses and then throws", async () => {
    const fetchImpl = vi.fn(async () => response(429));
    const sleepImpl = vi.fn(async () => {});
    await expect(
      fetchWithRetry(
        "https://example.test",
        {},
        { fetchImpl, retries: 2, baseDelayMs: 10, jitter: 0, sleepImpl },
      ),
    ).rejects.toMatchObject({ status: 429, retryable: true });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleepImpl).toHaveBeenCalledTimes(2);
  });

  it("retries network errors", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("network down");
      return response(200);
    });
    const result = await fetchWithRetry(
      "https://example.test",
      {},
      { fetchImpl, retries: 1, sleepImpl: async () => {} },
    );
    expect(result.status).toBe(200);
    expect(calls).toBe(2);
  });

  it("times out a hanging request and reports a timeout error", async () => {
    const fetchImpl = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          });
        }),
    );
    await expect(
      fetchWithRetry(
        "https://example.test",
        {},
        { fetchImpl: fetchImpl as unknown as typeof fetch, retries: 0, timeoutMs: 10 },
      ),
    ).rejects.toBeInstanceOf(HttpError);
    await expect(
      fetchWithRetry(
        "https://example.test",
        {},
        { fetchImpl: fetchImpl as unknown as typeof fetch, retries: 0, timeoutMs: 10 },
      ),
    ).rejects.toThrow(/timed out after 10ms/);
  });
});

describe("error sanitization", () => {
  it("redacts API keys, bearer tokens and GitHub tokens", () => {
    const raw =
      "Gemini failed with key AIzaSyA1234567890abcdefghijk and Bearer abc.def-12345 and ghp_1234567890abcdefghijklmnop";
    const clean = sanitizeErrorMessage(raw);
    expect(clean).not.toContain("AIza");
    expect(clean).not.toContain("abc.def-12345");
    expect(clean).not.toContain("ghp_");
    expect(clean).toContain("[redacted");
  });

  it("hides JSON payloads and bounds message length", () => {
    const clean = sanitizeErrorMessage(new Error(`Upstream failed: {"error":"secret body"}`));
    expect(clean).toContain("[details hidden]");
    expect(clean).not.toContain("secret body");
    expect(sanitizeErrorMessage("x".repeat(1000)).length).toBeLessThanOrEqual(280);
  });

  it("produces a stable short hash for the same input", () => {
    expect(simpleHash("question")).toBe(simpleHash("question"));
    expect(simpleHash("question")).not.toBe(simpleHash("other"));
  });
});
