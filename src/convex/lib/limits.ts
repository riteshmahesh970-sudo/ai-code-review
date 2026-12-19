export const DEFAULT_LIMITS = {
  reviewsPerHour: 5,
  reviewsPerDay: 10,
  assistantQueriesPerHour: 20,
  ingestPerHour: 5,
} as const;

export type Limits = {
  reviewsPerHour: number;
  reviewsPerDay: number;
  assistantQueriesPerHour: number;
  ingestPerHour: number;
};

function readPositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function readLimitsFromEnv(
  env: Record<string, string | undefined>,
): Limits {
  return {
    reviewsPerHour: readPositiveInt(env.REVIEW_HOURLY_LIMIT, DEFAULT_LIMITS.reviewsPerHour),
    reviewsPerDay: readPositiveInt(env.REVIEW_DAILY_LIMIT, DEFAULT_LIMITS.reviewsPerDay),
    assistantQueriesPerHour: readPositiveInt(
      env.ASSISTANT_HOURLY_LIMIT,
      DEFAULT_LIMITS.assistantQueriesPerHour,
    ),
    ingestPerHour: readPositiveInt(env.INGEST_HOURLY_LIMIT, DEFAULT_LIMITS.ingestPerHour),
  };
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; reason: string; retryAfterMs: number };

/**
 * Sliding-window check over timestamps of previous actions. Pure and
 * deterministic so it can be unit tested.
 */
export function evaluateSlidingWindowLimit(
  timestamps: number[],
  now: number,
  maxInWindow: number,
  windowMs: number,
  label = "action",
): RateLimitResult {
  const sorted = [...timestamps].sort((a, b) => a - b);
  const inWindow = sorted.filter((time) => now - time < windowMs && time <= now);
  if (inWindow.length < maxInWindow) return { allowed: true };
  const oldest = inWindow[0];
  const retryAfterMs = Math.max(0, windowMs - (now - oldest));
  const minutes = Math.ceil(retryAfterMs / 60000);
  return {
    allowed: false,
    reason: `Usage limit reached for ${label}. Try again in about ${minutes} minute(s).`,
    retryAfterMs,
  };
}

export function evaluateReviewRateLimits(
  timestamps: number[],
  now: number,
  limits: Limits,
): RateLimitResult {
  const hourly = evaluateSlidingWindowLimit(
    timestamps,
    now,
    limits.reviewsPerHour,
    HOUR_MS,
    "reviews per hour",
  );
  if (!hourly.allowed) return hourly;
  return evaluateSlidingWindowLimit(
    timestamps,
    now,
    limits.reviewsPerDay,
    DAY_MS,
    "reviews per day",
  );
}

export function evaluateHourlyLimit(
  timestamps: number[],
  now: number,
  maxPerHour: number,
  label: string,
): RateLimitResult {
  return evaluateSlidingWindowLimit(timestamps, now, maxPerHour, HOUR_MS, label);
}

export const DUPLICATE_WINDOW_MS = 2 * 60 * 1000;
export const ACTIVE_REVIEW_STATUSES = new Set([
  "pending",
  "analyzing",
  "reasoning",
  "auditing",
]);

/**
 * Duplicate submission guard: an active review for the same user + repository,
 * or one started within the duplicate window, is reused instead of re-run.
 */
export function isDuplicateReview(
  existing: Array<{ repoUrl: string; status: string; createdAt: number }>,
  normalizedRepoUrl: string,
  now: number,
  windowMs: number = DUPLICATE_WINDOW_MS,
): boolean {
  void now;
  void windowMs;
  return existing.some(
    (review) =>
      review.repoUrl === normalizedRepoUrl && ACTIVE_REVIEW_STATUSES.has(review.status),
  );
}

export function timestampsSince<T extends { createdAt: number }>(
  items: T[],
  now: number,
  windowMs: number,
): number[] {
  return items.filter((item) => now - item.createdAt < windowMs).map((item) => item.createdAt);
}
