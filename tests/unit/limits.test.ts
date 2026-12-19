import { describe, expect, it } from "vitest";
import { assertOwnership, canAccessOwnedResource } from "../../src/convex/lib/access";
import {
  DEFAULT_LIMITS,
  evaluateHourlyLimit,
  evaluateReviewRateLimits,
  evaluateSlidingWindowLimit,
  isDuplicateReview,
  readLimitsFromEnv,
} from "../../src/convex/lib/limits";
import { estimateCostUsd, readPricingFromEnv } from "../../src/convex/lib/pricing";

const HOUR = 60 * 60 * 1000;
const now = 1_700_000_000_000;

describe("rate limiting and usage limits", () => {
  it("allows usage below the limit and blocks at the limit", () => {
    expect(evaluateSlidingWindowLimit([now - 1000], now, 5, HOUR).allowed).toBe(true);
    const blocked = evaluateSlidingWindowLimit(
      [now - 3000, now - 2000, now - 1000],
      now,
      3,
      HOUR,
      "tests",
    );
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.reason).toContain("tests");
      expect(blocked.retryAfterMs).toBeGreaterThan(0);
    }
  });

  it("ignores timestamps outside the window", () => {
    const old = now - 2 * HOUR;
    expect(evaluateSlidingWindowLimit([old, old, old], now, 3, HOUR).allowed).toBe(true);
  });

  it("applies hourly then daily review limits", () => {
    const limits = { ...DEFAULT_LIMITS, reviewsPerHour: 2, reviewsPerDay: 3 };
    expect(evaluateReviewRateLimits([now - 10, now - 20], now, limits).allowed).toBe(false);
    const daily = evaluateReviewRateLimits(
      [now - 2 * HOUR, now - 3 * HOUR, now - 4 * HOUR],
      now,
      limits,
    );
    expect(daily.allowed).toBe(false);
    if (!daily.allowed) expect(daily.reason).toContain("per day");
  });

  it("reads limits from the environment with validation", () => {
    expect(readLimitsFromEnv({})).toEqual(DEFAULT_LIMITS);
    expect(readLimitsFromEnv({ REVIEW_HOURLY_LIMIT: "8", REVIEW_DAILY_LIMIT: "abc" })).toMatchObject({
      reviewsPerHour: 8,
      reviewsPerDay: DEFAULT_LIMITS.reviewsPerDay,
    });
    expect(evaluateHourlyLimit([now - 5], now, 1, "queries").allowed).toBe(false);
  });
});

describe("duplicate submission prevention", () => {
  it("treats active reviews for the same repository as duplicates", () => {
    const existing = [
      { repoUrl: "https://github.com/a/b", status: "pending", createdAt: now },
      { repoUrl: "https://github.com/a/b", status: "reasoning", createdAt: now - 1000 },
    ];
    expect(isDuplicateReview(existing, "https://github.com/a/b", now)).toBe(true);
    expect(isDuplicateReview(existing, "https://github.com/a/c", now)).toBe(false);
  });

  it("allows a new review after the previous one finished or failed", () => {
    const existing = [
      { repoUrl: "https://github.com/a/b", status: "completed", createdAt: now - 100 },
      { repoUrl: "https://github.com/a/b", status: "failed", createdAt: now - 50 },
    ];
    expect(isDuplicateReview(existing, "https://github.com/a/b", now)).toBe(false);
  });
});

describe("verified pricing estimates", () => {
  it("returns null unless both prices are configured and valid", () => {
    expect(readPricingFromEnv({})).toBeNull();
    expect(readPricingFromEnv({ GEMINI_INPUT_PRICE_PER_MILLION_USD: "0.1" })).toBeNull();
    expect(
      readPricingFromEnv({
        GEMINI_INPUT_PRICE_PER_MILLION_USD: "abc",
        GEMINI_OUTPUT_PRICE_PER_MILLION_USD: "0.4",
      }),
    ).toBeNull();
  });

  it("computes cost only when pricing is provided", () => {
    expect(estimateCostUsd({ inputTokens: 1000, outputTokens: 500 }, null)).toBeNull();
    const pricing = readPricingFromEnv({
      GEMINI_INPUT_PRICE_PER_MILLION_USD: "1",
      GEMINI_OUTPUT_PRICE_PER_MILLION_USD: "2",
      GEMINI_PRICING_SOURCE: "test price sheet",
    });
    expect(pricing?.source).toBe("test price sheet");
    expect(estimateCostUsd({ inputTokens: 1_000_000, outputTokens: 500_000 }, pricing)).toBe(2);
  });
});

describe("access control predicates", () => {
  it("allows only the owner to access stored resources", () => {
    expect(canAccessOwnedResource("user_1", "user_1")).toBe(true);
    expect(canAccessOwnedResource("user_2", "user_1")).toBe(false);
    expect(canAccessOwnedResource(null, "user_1")).toBe(false);
    expect(canAccessOwnedResource("user_1", undefined)).toBe(false);
  });

  it("throws a not-found error for non-owners", () => {
    expect(() => assertOwnership("user_1", "user_1", "Review not found")).not.toThrow();
    expect(() => assertOwnership("user_2", "user_1", "Review not found")).toThrow("Review not found");
  });
});
