import { describe, expect, it, vi } from "vitest";
import { requireEmailApiKey, sendOtpEmail } from "../../src/convex/lib/email";

describe("email OTP configuration", () => {
  it("requires EMAIL_API_KEY and has no built-in fallback key", () => {
    expect(() => requireEmailApiKey({})).toThrow(/Missing EMAIL_API_KEY/);
    expect(() => requireEmailApiKey({ EMAIL_API_KEY: "   " })).toThrow(
      /Missing EMAIL_API_KEY/,
    );
    expect(requireEmailApiKey({ EMAIL_API_KEY: " env-key " })).toBe("env-key");
  });

  it("sends the OTP with the key from the environment", async () => {
    const send = vi.fn(async () => ({ status: 200 }));
    await sendOtpEmail({
      email: "user@example.com",
      token: "123456",
      appName: "Auditflow",
      env: { EMAIL_API_KEY: "env-key" },
      send,
    });

    expect(send).toHaveBeenCalledTimes(1);
    const [url, body, config] = send.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
      { headers: Record<string, string> },
    ];
    expect(url).toBe("https://auth.freebuff.app/send_otp");
    expect(body).toMatchObject({
      to: "user@example.com",
      otp: "123456",
      appName: "Auditflow",
    });
    expect(config.headers["x-api-key"]).toBe("env-key");
  });

  it("refuses to send when EMAIL_API_KEY is missing", async () => {
    const send = vi.fn(async () => ({ status: 200 }));
    await expect(
      sendOtpEmail({
        email: "user@example.com",
        token: "123456",
        env: {},
        send,
      }),
    ).rejects.toThrow(/Missing EMAIL_API_KEY/);
    expect(send).not.toHaveBeenCalled();
  });

  it("does not expose credentials or provider details in thrown errors", async () => {
    const secretKey = "env-secret-key-123";
    const send = vi.fn(async () => {
      throw new Error(
        `Request failed with x-api-key: ${secretKey} and {"config":{"headers":{"x-api-key":"${secretKey}"}}}`,
      );
    });

    let caught: unknown;
    try {
      await sendOtpEmail({
        email: "user@example.com",
        token: "123456",
        env: { EMAIL_API_KEY: secretKey },
        send,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const message = (caught as Error).message;
    expect(message).toBe(
      "Failed to send verification code. Check EMAIL_API_KEY and the email service.",
    );
    expect(message).not.toContain(secretKey);
  });
});
