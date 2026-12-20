export class HttpError extends Error {
  status: number;
  retryable: boolean;
  constructor(message: string, status = 0, retryable = false) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.retryable = retryable;
  }
}

export type RetryOptions = {
  timeoutMs?: number;
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitter?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  onRetry?: (attempt: number, delayMs: number, error: unknown) => void;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || (status >= 500 && status <= 599);
}

export function computeBackoffDelay(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  jitter = 0.2,
  random: () => number = Math.random,
): number {
  const exponential = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt - 1));
  const spread = exponential * jitter;
  return Math.max(0, Math.round(exponential - spread + random() * spread * 2));
}

/**
 * fetch with a hard timeout and bounded exponential backoff.
 * Retries network failures, timeouts, 408/425/429 and 5xx responses.
 * Non-retryable 4xx responses fail immediately.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: RetryOptions = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const retries = Math.max(0, options.retries ?? 2);
  const baseDelayMs = options.baseDelayMs ?? 500;
  const maxDelayMs = options.maxDelayMs ?? 8_000;
  const jitter = options.jitter ?? 0.2;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleepImpl ?? defaultSleep;

  let lastError: unknown;
  for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      if (response.ok) return response;

      const retryable = isRetryableStatus(response.status);
      const error = new HttpError(
        `Request failed with status ${response.status}.`,
        response.status,
        retryable,
      );
      if (!retryable || attempt > retries) throw error;
      lastError = error;
    } catch (error) {
      const isAbort = error instanceof Error && error.name === "AbortError";
      const httpError =
        error instanceof HttpError
          ? error
          : new HttpError(
              isAbort ? `Request timed out after ${timeoutMs}ms.` : "Network request failed.",
              0,
              true,
            );
      if (!httpError.retryable || attempt > retries) throw httpError;
      lastError = httpError;
    } finally {
      clearTimeout(timer);
    }

    const delay = computeBackoffDelay(attempt, baseDelayMs, maxDelayMs, jitter);
    options.onRetry?.(attempt, delay, lastError);
    await sleep(delay);
  }

  throw lastError instanceof Error ? lastError : new Error("Request failed.");
}

export async function readJsonSafely<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    throw new HttpError("Response was not valid JSON.", response.status, false);
  }
}

export class FileSizeLimitError extends Error {
  limitBytes: number;
  constructor(limitBytes: number) {
    super(`Response exceeds the ${limitBytes}-byte size limit.`);
    this.name = "FileSizeLimitError";
    this.limitBytes = limitBytes;
  }
}

/**
 * Reads a text response while enforcing a byte limit before buffering the full
 * body. Rejects oversized Content-Length headers immediately, then counts bytes
 * from the stream and cancels the body as soon as the limit is exceeded.
 */
export async function readResponseTextWithLimit(
  response: Response,
  maxBytes: number,
): Promise<string> {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new Error("Maximum response size must be a positive number.");
  }

  const declaredHeader = response.headers.get("content-length");
  if (declaredHeader !== null) {
    const declared = Number(declaredHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      try {
        await response.body?.cancel();
      } catch {
        // Ignore cancel failures; the size error is the important result.
      }
      throw new FileSizeLimitError(maxBytes);
    }
  }

  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) throw new FileSizeLimitError(maxBytes);
    return new TextDecoder().decode(buffer);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Ignore cancel failures; the size error is the important result.
        }
        throw new FileSizeLimitError(maxBytes);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The reader may already be released after cancel().
    }
  }
}
