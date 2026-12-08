import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import {
  findSyncReceipt,
  recordSyncReceipt,
  requireOwnerId,
} from "./lib/auth";
import {
  applyResponseFieldRevisions,
  buildInitialResponseFieldRevisions,
  diffResponseFields,
  mergeResponseChanges,
} from "./lib/fieldMerge";
import { answerValueValidator } from "./schema";

/**
 * List responses for a specific form owned by the signed-in user.
 */
export const listResponsesByForm = query({
  args: { formId: v.id("forms") },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const form = await ctx.db.get(args.formId);
    if (!form || form.ownerId !== ownerId) {
      return [];
    }

    const rows = await ctx.db
      .query("responses")
      .withIndex("by_owner_and_form", (q) =>
        q.eq("ownerId", ownerId).eq("formId", args.formId),
      )
      .take(200);

    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

/**
 * Count submitted responses per form for the dashboard overview.
 */
export const getSubmissionCountsByOwner = query({
  args: {},
  handler: async (ctx) => {
    const ownerId = await requireOwnerId(ctx);
    const rows = await ctx.db
      .query("responses")
      .withIndex("by_owner_and_updated", (q) => q.eq("ownerId", ownerId))
      .order("desc")
      .take(500);

    const counts: Record<string, number> = {};
    for (const row of rows) {
      if (row.status === "submitted") {
        const key = String(row.formId);
        counts[key] = (counts[key] || 0) + 1;
      }
    }
    return counts;
  },
});

/**
 * Load a single response owned by the signed-in user.
 */
export const getResponse = query({
  args: { responseId: v.id("responses") },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const response = await ctx.db.get(args.responseId);
    if (!response || response.ownerId !== ownerId) {
      return null;
    }
    return response;
  },
});

/**
 * Load the latest draft response (or editable response) for the current user & form.
 */
export const getActiveDraftForForm = query({
  args: { formId: v.id("forms") },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const form = await ctx.db.get(args.formId);
    if (!form || form.ownerId !== ownerId) {
      return null;
    }

    const rows = await ctx.db
      .query("responses")
      .withIndex("by_owner_and_form", (q) =>
        q.eq("ownerId", ownerId).eq("formId", args.formId),
      )
      .take(50);

    const drafts = rows
      .filter((r) => r.status === "draft")
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return drafts[0] ?? null;
  },
});

/**
 * Save or update an in-progress draft response with idempotency & stale-revision detection.
 */
export const saveResponseDraft = mutation({
  args: {
    formId: v.id("forms"),
    responseId: v.optional(v.id("responses")),
    clientResponseId: v.optional(v.string()),
    operationId: v.string(),
    baseRevision: v.number(),
    respondentEmail: v.optional(v.string()),
    answers: v.record(v.string(), answerValueValidator),
    currentSectionIndex: v.number(),
    activeQuestionId: v.optional(v.string()),
    changedFields: v.optional(v.array(v.string())),
    preferLatest: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const form = await ctx.db.get(args.formId);
    if (!form || form.ownerId !== ownerId) {
      throw new Error("Form not found or access denied");
    }

    const receipt = await findSyncReceipt(ctx, ownerId, args.operationId);
    if (receipt) {
      const existingByReceipt = await ctx.db.get(
        receipt.entityId as Id<"responses">,
      );
      return {
        ok: true as const,
        status: "deduplicated" as const,
        revision: existingByReceipt?.revision ?? receipt.resultingRevision,
        response: existingByReceipt,
      };
    }

    let existing = args.responseId
      ? await ctx.db.get(args.responseId)
      : null;

    if (!existing && args.clientResponseId) {
      existing = await ctx.db
        .query("responses")
        .withIndex("by_owner_and_client", (q) =>
          q
            .eq("ownerId", ownerId)
            .eq("clientResponseId", args.clientResponseId),
        )
        .unique();
    }

    const now = Date.now();

    if (!existing) {
      const responseId = await ctx.db.insert("responses", {
        ownerId,
        formId: args.formId,
        clientResponseId: args.clientResponseId,
        respondentEmail: args.respondentEmail,
        answers: args.answers,
        currentSectionIndex: args.currentSectionIndex,
        activeQuestionId: args.activeQuestionId,
        status: "draft",
        revision: 1,
        fieldRevisions: buildInitialResponseFieldRevisions(
          { answers: args.answers },
          1,
        ),
        lastOperationId: args.operationId,
        startedAt: now,
        updatedAt: now,
      });

      await recordSyncReceipt(ctx, {
        ownerId,
        opId: args.operationId,
        entityType: "response",
        entityId: responseId,
        resultingRevision: 1,
        createdAt: now,
      });

      const created = await ctx.db.get(responseId);
      return {
        ok: true as const,
        status: "applied" as const,
        revision: 1,
        response: created,
      };
    }

    if (existing.ownerId !== ownerId || existing.formId !== args.formId) {
      throw new Error("Response access denied");
    }

    const incomingDraft = {
      respondentEmail: args.respondentEmail,
      answers: args.answers,
      currentSectionIndex: args.currentSectionIndex,
      activeQuestionId: args.activeQuestionId,
      status: "draft" as const,
    };
    const nextRevision = existing.revision + 1;

    if (args.baseRevision !== existing.revision) {
      if (args.changedFields && args.changedFields.length > 0) {
        const mergeResult = mergeResponseChanges(
          existing,
          incomingDraft,
          args.baseRevision,
          args.changedFields,
        );
        if (!mergeResult.ok) {
          if (!args.preferLatest) {
            return {
              ok: false as const,
              status: "conflict" as const,
              serverRevision: existing.revision,
              baseRevision: args.baseRevision,
              serverVersion: existing,
              conflictingFields: mergeResult.conflictingFields,
            };
          }
          const changedOnline = diffResponseFields(existing, incomingDraft);
          const onlineFieldRevisions = applyResponseFieldRevisions(
            existing.fieldRevisions,
            changedOnline,
            nextRevision,
            existing.revision,
          );
          await ctx.db.patch(existing._id, {
            respondentEmail: args.respondentEmail,
            answers: args.answers,
            currentSectionIndex: args.currentSectionIndex,
            activeQuestionId: args.activeQuestionId,
            revision: nextRevision,
            fieldRevisions: onlineFieldRevisions,
            lastOperationId: args.operationId,
            updatedAt: now,
          });
          await recordSyncReceipt(ctx, {
            ownerId,
            opId: args.operationId,
            entityType: "response",
            entityId: existing._id,
            resultingRevision: nextRevision,
            createdAt: now,
          });
          const updated = await ctx.db.get(existing._id);
          return {
            ok: true as const,
            status: "applied" as const,
            revision: nextRevision,
            response: updated,
          };
        }

        const nextFieldRevisions = applyResponseFieldRevisions(
          existing.fieldRevisions,
          mergeResult.appliedFields,
          nextRevision,
          existing.revision,
        );
        await ctx.db.patch(existing._id, {
          respondentEmail: mergeResult.merged.respondentEmail,
          answers: mergeResult.merged.answers,
          currentSectionIndex: mergeResult.merged.currentSectionIndex,
          activeQuestionId: mergeResult.merged.activeQuestionId,
          revision: nextRevision,
          fieldRevisions: nextFieldRevisions,
          lastOperationId: args.operationId,
          updatedAt: now,
        });

        await recordSyncReceipt(ctx, {
          ownerId,
          opId: args.operationId,
          entityType: "response",
          entityId: existing._id,
          resultingRevision: nextRevision,
          createdAt: now,
        });

        const updated = await ctx.db.get(existing._id);
        return {
          ok: true as const,
          status: "merged" as const,
          revision: nextRevision,
          mergedFields: mergeResult.appliedFields,
          response: updated,
        };
      }

      return {
        ok: false as const,
        status: "conflict" as const,
        serverRevision: existing.revision,
        baseRevision: args.baseRevision,
        serverVersion: existing,
        conflictingFields: [] as string[],
      };
    }

    const changed = diffResponseFields(existing, incomingDraft);
    const nextFieldRevisions = applyResponseFieldRevisions(
      existing.fieldRevisions,
      changed,
      nextRevision,
      existing.revision,
    );

    await ctx.db.patch(existing._id, {
      respondentEmail: args.respondentEmail,
      answers: args.answers,
      currentSectionIndex: args.currentSectionIndex,
      activeQuestionId: args.activeQuestionId,
      revision: nextRevision,
      fieldRevisions: nextFieldRevisions,
      lastOperationId: args.operationId,
      updatedAt: now,
    });

    await recordSyncReceipt(ctx, {
      ownerId,
      opId: args.operationId,
      entityType: "response",
      entityId: existing._id,
      resultingRevision: nextRevision,
      createdAt: now,
    });

    const updated = await ctx.db.get(existing._id);
    return {
      ok: true as const,
      status: "applied" as const,
      revision: nextRevision,
      response: updated,
    };
  },
});

/**
 * Submit a completed response (either creating a new submitted record or finalizing a draft).
 */
export const submitResponse = mutation({
  args: {
    formId: v.id("forms"),
    responseId: v.optional(v.id("responses")),
    clientResponseId: v.optional(v.string()),
    operationId: v.string(),
    baseRevision: v.number(),
    respondentEmail: v.optional(v.string()),
    answers: v.record(v.string(), answerValueValidator),
    currentSectionIndex: v.number(),
    activeQuestionId: v.optional(v.string()),
    changedFields: v.optional(v.array(v.string())),
    preferLatest: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const form = await ctx.db.get(args.formId);
    if (!form || form.ownerId !== ownerId) {
      throw new Error("Form not found or access denied");
    }

    const receipt = await findSyncReceipt(ctx, ownerId, args.operationId);
    if (receipt) {
      const existingByReceipt = await ctx.db.get(
        receipt.entityId as Id<"responses">,
      );
      return {
        ok: true as const,
        status: "deduplicated" as const,
        revision: existingByReceipt?.revision ?? receipt.resultingRevision,
        response: existingByReceipt,
      };
    }

    let existing = args.responseId
      ? await ctx.db.get(args.responseId)
      : null;

    if (!existing && args.clientResponseId) {
      existing = await ctx.db
        .query("responses")
        .withIndex("by_owner_and_client", (q) =>
          q
            .eq("ownerId", ownerId)
            .eq("clientResponseId", args.clientResponseId),
        )
        .unique();
    }

    const now = Date.now();

    if (!existing) {
      const responseId = await ctx.db.insert("responses", {
        ownerId,
        formId: args.formId,
        clientResponseId: args.clientResponseId,
        respondentEmail: args.respondentEmail,
        answers: args.answers,
        currentSectionIndex: args.currentSectionIndex,
        activeQuestionId: args.activeQuestionId,
        status: "submitted",
        revision: 1,
        fieldRevisions: buildInitialResponseFieldRevisions(
          { answers: args.answers },
          1,
        ),
        lastOperationId: args.operationId,
        startedAt: now,
        updatedAt: now,
        submittedAt: now,
      });

      await recordSyncReceipt(ctx, {
        ownerId,
        opId: args.operationId,
        entityType: "response",
        entityId: responseId,
        resultingRevision: 1,
        createdAt: now,
      });

      const created = await ctx.db.get(responseId);
      return {
        ok: true as const,
        status: "applied" as const,
        revision: 1,
        response: created,
      };
    }

    if (existing.ownerId !== ownerId || existing.formId !== args.formId) {
      throw new Error("Response access denied");
    }

    if (
      existing.status === "submitted" &&
      !form.settings.allowResponseEdits
    ) {
      throw new Error("Response edits are disabled for this form");
    }

    const incomingSubmit = {
      respondentEmail: args.respondentEmail,
      answers: args.answers,
      currentSectionIndex: args.currentSectionIndex,
      activeQuestionId: args.activeQuestionId,
      status: "submitted" as const,
    };
    const nextRevision = existing.revision + 1;

    if (args.baseRevision !== existing.revision) {
      if (args.changedFields && args.changedFields.length > 0) {
        const submitChanged = args.changedFields.includes("__status")
          ? args.changedFields
          : [...args.changedFields, "__status"];
        const mergeResult = mergeResponseChanges(
          existing,
          incomingSubmit,
          args.baseRevision,
          submitChanged,
        );
        if (!mergeResult.ok) {
          if (!args.preferLatest) {
            return {
              ok: false as const,
              status: "conflict" as const,
              serverRevision: existing.revision,
              baseRevision: args.baseRevision,
              serverVersion: existing,
              conflictingFields: mergeResult.conflictingFields,
            };
          }
          const changedOnline = diffResponseFields(existing, incomingSubmit);
          const onlineFieldRevisions = applyResponseFieldRevisions(
            existing.fieldRevisions,
            changedOnline,
            nextRevision,
            existing.revision,
          );
          await ctx.db.patch(existing._id, {
            respondentEmail: args.respondentEmail,
            answers: args.answers,
            currentSectionIndex: args.currentSectionIndex,
            activeQuestionId: args.activeQuestionId,
            status: "submitted",
            revision: nextRevision,
            fieldRevisions: onlineFieldRevisions,
            lastOperationId: args.operationId,
            updatedAt: now,
            submittedAt: existing.submittedAt ?? now,
          });
          await recordSyncReceipt(ctx, {
            ownerId,
            opId: args.operationId,
            entityType: "response",
            entityId: existing._id,
            resultingRevision: nextRevision,
            createdAt: now,
          });
          const updated = await ctx.db.get(existing._id);
          return {
            ok: true as const,
            status: "applied" as const,
            revision: nextRevision,
            response: updated,
          };
        }

        const nextFieldRevisions = applyResponseFieldRevisions(
          existing.fieldRevisions,
          mergeResult.appliedFields,
          nextRevision,
          existing.revision,
        );
        await ctx.db.patch(existing._id, {
          respondentEmail: mergeResult.merged.respondentEmail,
          answers: mergeResult.merged.answers,
          currentSectionIndex: mergeResult.merged.currentSectionIndex,
          activeQuestionId: mergeResult.merged.activeQuestionId,
          status: "submitted",
          revision: nextRevision,
          fieldRevisions: nextFieldRevisions,
          lastOperationId: args.operationId,
          updatedAt: now,
          submittedAt: existing.submittedAt ?? now,
        });

        await recordSyncReceipt(ctx, {
          ownerId,
          opId: args.operationId,
          entityType: "response",
          entityId: existing._id,
          resultingRevision: nextRevision,
          createdAt: now,
        });

        const updated = await ctx.db.get(existing._id);
        return {
          ok: true as const,
          status: "merged" as const,
          revision: nextRevision,
          mergedFields: mergeResult.appliedFields,
          response: updated,
        };
      }

      return {
        ok: false as const,
        status: "conflict" as const,
        serverRevision: existing.revision,
        baseRevision: args.baseRevision,
        serverVersion: existing,
        conflictingFields: [] as string[],
      };
    }

    const changed = diffResponseFields(existing, incomingSubmit);
    const nextFieldRevisions = applyResponseFieldRevisions(
      existing.fieldRevisions,
      changed,
      nextRevision,
      existing.revision,
    );

    await ctx.db.patch(existing._id, {
      respondentEmail: args.respondentEmail,
      answers: args.answers,
      currentSectionIndex: args.currentSectionIndex,
      activeQuestionId: args.activeQuestionId,
      status: "submitted",
      revision: nextRevision,
      fieldRevisions: nextFieldRevisions,
      lastOperationId: args.operationId,
      updatedAt: now,
      submittedAt: existing.submittedAt ?? now,
    });

    await recordSyncReceipt(ctx, {
      ownerId,
      opId: args.operationId,
      entityType: "response",
      entityId: existing._id,
      resultingRevision: nextRevision,
      createdAt: now,
    });

    const updated = await ctx.db.get(existing._id);
    return {
      ok: true as const,
      status: "applied" as const,
      revision: nextRevision,
      response: updated,
    };
  },
});

