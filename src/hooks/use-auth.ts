import { api } from "@/convex/_generated/api";
import { isConvexConfigured, MISSING_CONVEX_URL_MESSAGE } from "@/lib/config";
import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useQuery } from "convex/react";

function useConfiguredAuth() {
  const { isLoading: isAuthLoading, isAuthenticated } = useConvexAuth();
  const user = useQuery(api.users.currentUser);
  const { signIn, signOut } = useAuthActions();

  // Derive isLoading directly from the dependencies instead of managing separate state
  const isLoading = isAuthLoading || user === undefined;

  return {
    isLoading,
    isAuthenticated,
    user,
    configured: true,
    signIn,
    signOut,
  };
}

function useUnconfiguredAuth() {
  return {
    isLoading: false,
    isAuthenticated: false,
    user: null,
    configured: false,
    // Never pretend sign-in succeeded when there is no backend URL.
    signIn: async (..._args: unknown[]): Promise<never> => {
      void _args;
      throw new Error(MISSING_CONVEX_URL_MESSAGE);
    },
    signOut: async () => {},
  };
}

export const useAuth = isConvexConfigured ? useConfiguredAuth : useUnconfiguredAuth;
