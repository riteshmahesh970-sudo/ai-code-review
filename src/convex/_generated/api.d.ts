/* eslint-disable */
/**
 * Generated `api` utility types (checked in so CI and offline builds work
 * without a Convex deployment). `npx convex dev` regenerates this folder.
 */
import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";
import type * as aiReview from "../aiReview.js";
import type * as auth from "../auth.js";
import type * as documents from "../documents.js";
import type * as http from "../http.js";
import type * as reviews from "../reviews.js";
import type * as users from "../users.js";

declare const fullApi: ApiFromModules<{
  aiReview: typeof aiReview;
  auth: typeof auth;
  documents: typeof documents;
  http: typeof http;
  reviews: typeof reviews;
  users: typeof users;
}>;

export declare const api: FilterApi<typeof fullApi, FunctionReference<any, "public">>;
export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">>;
