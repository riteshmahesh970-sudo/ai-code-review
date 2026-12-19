export type PricingConfig = {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  source: string;
};

/**
 * Cost estimates are shown only when an operator explicitly configures
 * verified per-token prices. Auditflow never hardcodes vendor prices.
 */
export function readPricingFromEnv(
  env: Record<string, string | undefined>,
): PricingConfig | null {
  const input = Number(env.GEMINI_INPUT_PRICE_PER_MILLION_USD);
  const output = Number(env.GEMINI_OUTPUT_PRICE_PER_MILLION_USD);
  if (!env.GEMINI_INPUT_PRICE_PER_MILLION_USD || !env.GEMINI_OUTPUT_PRICE_PER_MILLION_USD) {
    return null;
  }
  if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) {
    return null;
  }
  return {
    inputPerMillionUsd: input,
    outputPerMillionUsd: output,
    source: env.GEMINI_PRICING_SOURCE?.trim() || "operator-configured environment prices",
  };
}

export function estimateCostUsd(
  usage: { inputTokens: number; outputTokens: number },
  pricing: PricingConfig | null,
): number | null {
  if (!pricing) return null;
  const inputTokens = Math.max(0, usage.inputTokens);
  const outputTokens = Math.max(0, usage.outputTokens);
  const cost =
    (inputTokens / 1_000_000) * pricing.inputPerMillionUsd +
    (outputTokens / 1_000_000) * pricing.outputPerMillionUsd;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
