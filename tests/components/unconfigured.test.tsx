import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterAll, describe, expect, it, vi } from "vitest";
import AuthPage from "../../src/pages/Auth";
import Landing from "../../src/pages/Landing";
import NotFound from "../../src/pages/NotFound";
import { MISSING_CONVEX_URL_MESSAGE, readConvexUrl } from "../../src/lib/config";

// useAuth selects its implementation on import, before a beforeEach hook runs.
vi.hoisted(() => {
  vi.stubEnv("VITE_CONVEX_URL", undefined);
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("missing backend configuration handling", () => {
  it("reads the Convex URL only when it is set and non-blank", () => {
    expect(readConvexUrl({})).toBeNull();
    expect(readConvexUrl({ VITE_CONVEX_URL: "   " })).toBeNull();
    expect(readConvexUrl({ VITE_CONVEX_URL: " https://demo.convex.cloud " })).toBe(
      "https://demo.convex.cloud",
    );
  });

  it("renders the landing page with a configuration notice instead of a blank page", () => {
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("heading", { name: /Multi-agent code review/i }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/Backend is not configured/i).length,
    ).toBeGreaterThan(0);
  });

  it("shows a clear error when guest sign-in is used without a backend", async () => {
    render(
      <MemoryRouter initialEntries={["/auth"]}>
        <AuthPage />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Backend is not configured/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Continue as Guest/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(MISSING_CONVEX_URL_MESSAGE);
    });
    expect(screen.getByRole("button", { name: /Continue as Guest/i })).not.toBeDisabled();
  });

  it("gives the 404 page a link back to the landing page", () => {
    render(
      <MemoryRouter initialEntries={["/missing"]}>
        <NotFound />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: /Page not found/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to home/i })).toHaveAttribute("href", "/");
  });
});
