/**
 * Removes credentials, tokens and request bodies from error text before it is
 * stored or logged. Never include stack traces in stored messages.
 */
export function sanitizeErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error.";
  let message = raw;
  // API keys and bearer tokens
  message = message.replace(/(AIza[0-9A-Za-z_-]{20,})/g, "[redacted-key]");
  message = message.replace(/\b(fb_email_[A-Za-z0-9_-]{8,})\b/g, "[redacted-key]");
  message = message.replace(/\b((?:sk|pk)_(?:live|test)_[A-Za-z0-9]{8,})\b/g, "[redacted-key]");
  message = message.replace(/\b(AKIA[0-9A-Z]{16})\b/g, "[redacted-key]");
  message = message.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[redacted]");
  message = message.replace(/(x-goog-api-key["':=\s]+)[^\s"',}]+/gi, "$1[redacted]");
  message = message.replace(/(x-api-key["':=\s]+)[^\s"',}]+/gi, "$1[redacted]");
  message = message.replace(
    /(authorization["':=\s]+(?:bearer\s+)?)[^\s"',}]+/gi,
    "$1[redacted]",
  );
  message = message.replace(
    /([?&](?:key|api_key|apikey|token|access_token|password)=)[^&\s"']+/gi,
    "$1[redacted]",
  );
  message = message.replace(/(gh[pousr]_[A-Za-z0-9]{20,})/g, "[redacted-token]");
  // Pretty-printed JSON bodies or long payloads
  message = message.replace(/\{[\s\S]*\}$/, "[details hidden]");
  message = message.replace(/\s+/g, " ").trim();
  if (message.length > 280) message = `${message.slice(0, 277)}...`;
  return message || "Unknown error.";
}

/** Constant-size fingerprint used for request deduping without storing content. */
export function simpleHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
