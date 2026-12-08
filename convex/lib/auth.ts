import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Resolve the authenticated Clerk user identifier from Convex auth context.
 * Never trusts client-supplied owner IDs.
 */
export async function requireOwnerId(
  ctx: QueryCtx | MutationCtx,
): Promise<string> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error("Authentication required");
  }
  return identity.tokenIdentifier;
}

/**
 * Look up a prior sync operation receipt for idempotent retries.
 */
export async function findSyncReceipt(
  ctx: MutationCtx,
  ownerId: string,
  opId: string,
) {
  return await ctx.db
    .query("syncReceipts")
    .withIndex("by_owner_and_op", (q) =>
      q.eq("ownerId", ownerId).eq("opId", opId),
    )
    .unique();
}

/**
 * Record an applied operation receipt so retries do not duplicate writes.
 */
export async function recordSyncReceipt(
  ctx: MutationCtx,
  params: {
    ownerId: string;
    opId: string;
    entityType: "form" | "response" | "checkpoint";
    entityId: string;
    resultingRevision: number;
    createdAt: number;
  },
) {
  await ctx.db.insert("syncReceipts", params);
}

