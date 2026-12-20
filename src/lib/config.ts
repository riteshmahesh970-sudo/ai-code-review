export const MISSING_CONVEX_URL_MESSAGE =
  "Backend is not configured. Set VITE_CONVEX_URL in .env.local and restart the dev server.";

/** Reads the public Convex URL from Vite env, returning null when absent/blank. */
export function readConvexUrl(
  env: Record<string, string | undefined> = import.meta.env as Record<
    string,
    string | undefined
  >,
): string | null {
  const value = typeof env.VITE_CONVEX_URL === "string" ? env.VITE_CONVEX_URL.trim() : "";
  return value.length > 0 ? value : null;
}

export const isConvexConfigured = readConvexUrl() !== null;
