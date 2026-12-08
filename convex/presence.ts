import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireOwnerId } from "./lib/auth";
import { appModeValidator } from "./schema";

/**
 * Record an active device presence heartbeat for a form.
 */
export const heartbeat = mutation({
  args: {
    formId: v.id("forms"),
    deviceId: v.string(),
    mode: appModeValidator,
    deviceLabel: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const form = await ctx.db.get(args.formId);
    if (!form || form.ownerId !== ownerId) {
      return null;
    }

    const existing = await ctx.db
      .query("formPresence")
      .withIndex("by_owner_form_device", (q) =>
        q
          .eq("ownerId", ownerId)
          .eq("formId", args.formId)
          .eq("deviceId", args.deviceId),
      )
      .unique();

    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        mode: args.mode,
        deviceLabel: args.deviceLabel,
        lastSeenAt: now,
      });
      return existing._id;
    }

    return await ctx.db.insert("formPresence", {
      ownerId,
      formId: args.formId,
      deviceId: args.deviceId,
      mode: args.mode,
      deviceLabel: args.deviceLabel,
      lastSeenAt: now,
    });
  },
});

/**
 * Remove this device's presence heartbeat when leaving a form or closing the tab.
 */
export const leave = mutation({
  args: {
    formId: v.id("forms"),
    deviceId: v.string(),
  },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const existing = await ctx.db
      .query("formPresence")
      .withIndex("by_owner_form_device", (q) =>
        q
          .eq("ownerId", ownerId)
          .eq("formId", args.formId)
          .eq("deviceId", args.deviceId),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
    }
  },
});

/**
 * List recent heartbeats for this form; freshness filtering happens client-side.
 */
export const listActiveDevices = query({
  args: { formId: v.id("forms") },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const form = await ctx.db.get(args.formId);
    if (!form || form.ownerId !== ownerId) {
      return [];
    }

    return await ctx.db
      .query("formPresence")
      .withIndex("by_owner_and_form", (q) =>
        q.eq("ownerId", ownerId).eq("formId", args.formId),
      )
      .take(20);
  },
});

