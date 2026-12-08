import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireOwnerId } from "./lib/auth";
import { appModeValidator } from "./schema";

/**
 * Retrieve the signed-in user's latest cross-device resume checkpoint.
 */
export const getCheckpoint = query({
  args: {},
  handler: async (ctx) => {
    const ownerId = await requireOwnerId(ctx);
    return await ctx.db
      .query("resumeCheckpoints")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .unique();
  },
});

/**
 * Persist or update the user's cross-device resume checkpoint.
 * Device-only fields (caret/selection) stay in local IndexedDB.
 */
export const saveCheckpoint = mutation({
  args: {
    activeFormId: v.optional(v.id("forms")),
    activeLocalFormId: v.optional(v.string()),
    activeResponseId: v.optional(v.id("responses")),
    route: v.string(),
    mode: appModeValidator,
    currentSectionId: v.optional(v.string()),
    currentSectionIndex: v.optional(v.number()),
    activeQuestionId: v.optional(v.string()),
    activeFieldKey: v.optional(v.string()),
    selectedFieldId: v.optional(v.string()),
    openEditorPanel: v.optional(v.string()),
    searchQuery: v.optional(v.string()),
    statusFilter: v.optional(v.string()),
    activeTab: v.optional(v.string()),
    lastSavedVersion: v.optional(v.number()),
    lastSavedAt: v.optional(v.number()),
    deviceId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const existing = await ctx.db
      .query("resumeCheckpoints")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .unique();

    const now = Date.now();
    const payload = {
      ownerId,
      activeFormId: args.activeFormId,
      activeLocalFormId: args.activeLocalFormId,
      activeResponseId: args.activeResponseId,
      route: args.route,
      mode: args.mode,
      currentSectionId: args.currentSectionId,
      currentSectionIndex: args.currentSectionIndex,
      activeQuestionId: args.activeQuestionId,
      activeFieldKey: args.activeFieldKey,
      selectedFieldId: args.selectedFieldId,
      openEditorPanel: args.openEditorPanel,
      searchQuery: args.searchQuery,
      statusFilter: args.statusFilter,
      activeTab: args.activeTab,
      lastSavedVersion: args.lastSavedVersion,
      lastSavedAt: args.lastSavedAt,
      deviceId: args.deviceId,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, payload);
      return await ctx.db.get(existing._id);
    }

    const id = await ctx.db.insert("resumeCheckpoints", payload);
    return await ctx.db.get(id);
  },
});

