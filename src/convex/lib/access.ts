/**
 * User-level access control predicate used by Convex queries and mutations.
 * A resource is accessible only when the signed-in identity owns it.
 */
export function canAccessOwnedResource(
  actorId: string | null | undefined,
  ownerId: string | null | undefined,
): boolean {
  if (!actorId || !ownerId) return false;
  return actorId === ownerId;
}

export function assertOwnership(
  actorId: string | null | undefined,
  ownerId: string | null | undefined,
  notFoundMessage = "Resource not found",
): void {
  if (!canAccessOwnedResource(actorId, ownerId)) {
    throw new Error(notFoundMessage);
  }
}
