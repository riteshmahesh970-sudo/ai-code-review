/**
 * Email OTP delivery helpers. The API key must come from Convex environment
 * variables; no credential is embedded in source code.
 */
export function requireEmailApiKey(
  env: Record<string, string | undefined> = process.env,
): string {
  const key = env.EMAIL_API_KEY?.trim();
  if (!key) {
    throw new Error("Missing EMAIL_API_KEY in Convex environment variables.");
  }
  return key;
}

export type OtpEmailSender = (
  url: string,
  data: Record<string, unknown>,
  config: { headers: Record<string, string> },
) => Promise<unknown>;

export async function sendOtpEmail(options: {
  email: string;
  token: string;
  appName?: string;
  env?: Record<string, string | undefined>;
  send: OtpEmailSender;
}): Promise<void> {
  const emailApiKey = requireEmailApiKey(options.env);
  try {
    await options.send(
      "https://auth.freebuff.app/send_otp",
      {
        to: options.email,
        otp: options.token,
        appName: options.appName || "a freebuff.com application",
      },
      { headers: { "x-api-key": emailApiKey } },
    );
  } catch {
    // Never include upstream error details: they can contain request headers.
    throw new Error("Failed to send verification code. Check EMAIL_API_KEY and the email service.");
  }
}
