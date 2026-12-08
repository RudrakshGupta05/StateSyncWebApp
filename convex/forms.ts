import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import {
  findSyncReceipt,
  recordSyncReceipt,
  requireOwnerId,
} from "./lib/auth";
import {
  applyFormFieldRevisions,
  buildInitialFormFieldRevisions,
  diffFormFields,
  mergeFormChanges,
} from "./lib/fieldMerge";
import {
  formSettingsValidator,
  questionValidator,
  sectionValidator,
} from "./schema";

const statusValidator = v.union(v.literal("draft"), v.literal("published"));

/**
 * List all forms owned by the signed-in user, newest first.
 */
export const listForms = query({
  args: {},
  handler: async (ctx) => {
    const ownerId = await requireOwnerId(ctx);
    return await ctx.db
      .query("forms")
      .withIndex("by_owner_and_updated", (q) => q.eq("ownerId", ownerId))
      .order("desc")
      .take(100);
  },
});

/**
 * Load a single form owned by the signed-in user.
 */
export const getForm = query({
  args: { formId: v.id("forms") },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const form = await ctx.db.get(args.formId);
    if (!form || form.ownerId !== ownerId) {
      return null;
    }
    return form;
  },
});

/**
 * Create a new form (idempotent via operationId / clientId for offline-first sync).
 */
export const createForm = mutation({
  args: {
    operationId: v.string(),
    clientId: v.optional(v.string()),
    title: v.string(),
    description: v.string(),
    status: v.optional(statusValidator),
    sections: v.array(sectionValidator),
    questions: v.array(questionValidator),
    settings: formSettingsValidator,
  },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const receipt = await findSyncReceipt(ctx, ownerId, args.operationId);
    if (receipt) {
      const existing = await ctx.db.get(receipt.entityId as Id<"forms">);
      return {
        ok: true as const,
        status: "deduplicated" as const,
        revision: receipt.resultingRevision,
        form: existing,
      };
    }

    if (args.clientId) {
      const byClient = await ctx.db
        .query("forms")
        .withIndex("by_owner_and_client", (q) =>
          q.eq("ownerId", ownerId).eq("clientId", args.clientId),
        )
        .unique();
      if (byClient) {
        await recordSyncReceipt(ctx, {
          ownerId,
          opId: args.operationId,
          entityType: "form",
          entityId: byClient._id,
          resultingRevision: byClient.revision,
          createdAt: Date.now(),
        });
        return {
          ok: true as const,
          status: "deduplicated" as const,
          revision: byClient.revision,
          form: byClient,
        };
      }
    }

    const now = Date.now();
    const status = args.status ?? "draft";
    const formId = await ctx.db.insert("forms", {
      ownerId,
      clientId: args.clientId,
      title: args.title,
      description: args.description,
      status,
      sections: args.sections,
      questions: args.questions,
      settings: args.settings,
      revision: 1,
      fieldRevisions: buildInitialFormFieldRevisions(
        { questions: args.questions },
        1,
      ),
      lastOperationId: args.operationId,
      updatedAt: now,
      publishedAt: status === "published" ? now : undefined,
    });

    await recordSyncReceipt(ctx, {
      ownerId,
      opId: args.operationId,
      entityType: "form",
      entityId: formId,
      resultingRevision: 1,
      createdAt: now,
    });

    const form = await ctx.db.get(formId);
    return {
      ok: true as const,
      status: "applied" as const,
      revision: 1,
      form,
    };
  },
});

/**
 * Update a form's content, status, and settings with optimistic revision checking.
 */
export const updateForm = mutation({
  args: {
    formId: v.id("forms"),
    operationId: v.string(),
    baseRevision: v.number(),
    title: v.string(),
    description: v.string(),
    status: statusValidator,
    sections: v.array(sectionValidator),
    questions: v.array(questionValidator),
    settings: formSettingsValidator,
    changedFields: v.optional(v.array(v.string())),
    preferLatest: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const receipt = await findSyncReceipt(ctx, ownerId, args.operationId);
    const existing = await ctx.db.get(args.formId);
    if (!existing || existing.ownerId !== ownerId) {
      throw new Error("Form not found or access denied");
    }

    if (receipt) {
      return {
        ok: true as const,
        status: "deduplicated" as const,
        revision: existing.revision,
        form: existing,
      };
    }

    const incoming = {
      title: args.title,
      description: args.description,
      status: args.status,
      sections: args.sections,
      questions: args.questions,
      settings: args.settings,
    };
    const now = Date.now();
    const nextRevision = existing.revision + 1;

    if (args.baseRevision !== existing.revision) {
      if (args.changedFields && args.changedFields.length > 0) {
        const mergeResult = mergeFormChanges(
          existing,
          incoming,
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

          // Online concurrent edit: adapt latest incoming changes without conflict spam
          const changedOnline = diffFormFields(existing, incoming);
          const onlineFieldRevisions = applyFormFieldRevisions(
            existing.fieldRevisions,
            changedOnline,
            nextRevision,
            existing.revision,
          );
          await ctx.db.patch(args.formId, {
            ...incoming,
            revision: nextRevision,
            fieldRevisions: onlineFieldRevisions,
            lastOperationId: args.operationId,
            updatedAt: now,
            publishedAt:
              incoming.status === "published"
                ? existing.publishedAt ?? now
                : existing.publishedAt,
          });
          await recordSyncReceipt(ctx, {
            ownerId,
            opId: args.operationId,
            entityType: "form",
            entityId: args.formId,
            resultingRevision: nextRevision,
            createdAt: now,
          });
          const updated = await ctx.db.get(args.formId);
          return {
            ok: true as const,
            status: "applied" as const,
            revision: nextRevision,
            form: updated,
          };
        }

        const nextFieldRevisions = applyFormFieldRevisions(
          existing.fieldRevisions,
          mergeResult.appliedFields,
          nextRevision,
          existing.revision,
        );
        await ctx.db.patch(args.formId, {
          ...mergeResult.merged,
          revision: nextRevision,
          fieldRevisions: nextFieldRevisions,
          lastOperationId: args.operationId,
          updatedAt: now,
          publishedAt:
            mergeResult.merged.status === "published"
              ? existing.publishedAt ?? now
              : existing.publishedAt,
        });

        await recordSyncReceipt(ctx, {
          ownerId,
          opId: args.operationId,
          entityType: "form",
          entityId: args.formId,
          resultingRevision: nextRevision,
          createdAt: now,
        });

        const updated = await ctx.db.get(args.formId);
        return {
          ok: true as const,
          status: "merged" as const,
          revision: nextRevision,
          mergedFields: mergeResult.appliedFields,
          form: updated,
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

    const changed = diffFormFields(existing, incoming);
    const nextFieldRevisions = applyFormFieldRevisions(
      existing.fieldRevisions,
      changed,
      nextRevision,
      existing.revision,
    );

    await ctx.db.patch(args.formId, {
      title: args.title,
      description: args.description,
      status: args.status,
      sections: args.sections,
      questions: args.questions,
      settings: args.settings,
      revision: nextRevision,
      fieldRevisions: nextFieldRevisions,
      lastOperationId: args.operationId,
      updatedAt: now,
      publishedAt:
        args.status === "published"
          ? existing.publishedAt ?? now
          : existing.publishedAt,
    });

    await recordSyncReceipt(ctx, {
      ownerId,
      opId: args.operationId,
      entityType: "form",
      entityId: args.formId,
      resultingRevision: nextRevision,
      createdAt: now,
    });

    const updated = await ctx.db.get(args.formId);
    return {
      ok: true as const,
      status: "applied" as const,
      revision: nextRevision,
      form: updated,
    };
  },
});

/**
 * Update only a form's settings and optional publication status with conflict detection.
 */
export const saveFormSettings = mutation({
  args: {
    formId: v.id("forms"),
    operationId: v.string(),
    baseRevision: v.number(),
    settings: formSettingsValidator,
    status: v.optional(statusValidator),
    preferLatest: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const receipt = await findSyncReceipt(ctx, ownerId, args.operationId);
    const existing = await ctx.db.get(args.formId);
    if (!existing || existing.ownerId !== ownerId) {
      throw new Error("Form not found or access denied");
    }

    if (receipt) {
      return {
        ok: true as const,
        status: "deduplicated" as const,
        revision: existing.revision,
        form: existing,
      };
    }

    const nextStatus = args.status ?? existing.status;
    const incoming = {
      title: existing.title,
      description: existing.description,
      status: nextStatus,
      sections: existing.sections,
      questions: existing.questions,
      settings: args.settings,
    };
    const now = Date.now();
    const nextRevision = existing.revision + 1;

    if (args.baseRevision !== existing.revision) {
      const changed = [
        "settings",
        ...(args.status && args.status !== existing.status ? ["status"] : []),
      ];
      const mergeResult = mergeFormChanges(
        existing,
        incoming,
        args.baseRevision,
        changed,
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
        const changedOnline = diffFormFields(existing, incoming);
        const onlineFieldRevisions = applyFormFieldRevisions(
          existing.fieldRevisions,
          changedOnline,
          nextRevision,
          existing.revision,
        );
        await ctx.db.patch(args.formId, {
          settings: args.settings,
          status: nextStatus,
          revision: nextRevision,
          fieldRevisions: onlineFieldRevisions,
          lastOperationId: args.operationId,
          updatedAt: now,
          publishedAt:
            nextStatus === "published"
              ? existing.publishedAt ?? now
              : existing.publishedAt,
        });
        await recordSyncReceipt(ctx, {
          ownerId,
          opId: args.operationId,
          entityType: "form",
          entityId: args.formId,
          resultingRevision: nextRevision,
          createdAt: now,
        });
        const updated = await ctx.db.get(args.formId);
        return {
          ok: true as const,
          status: "applied" as const,
          revision: nextRevision,
          form: updated,
        };
      }

      const nextFieldRevisions = applyFormFieldRevisions(
        existing.fieldRevisions,
        mergeResult.appliedFields,
        nextRevision,
        existing.revision,
      );
      await ctx.db.patch(args.formId, {
        settings: mergeResult.merged.settings,
        status: mergeResult.merged.status,
        revision: nextRevision,
        fieldRevisions: nextFieldRevisions,
        lastOperationId: args.operationId,
        updatedAt: now,
        publishedAt:
          mergeResult.merged.status === "published"
            ? existing.publishedAt ?? now
            : existing.publishedAt,
      });

      await recordSyncReceipt(ctx, {
        ownerId,
        opId: args.operationId,
        entityType: "form",
        entityId: args.formId,
        resultingRevision: nextRevision,
        createdAt: now,
      });

      const updated = await ctx.db.get(args.formId);
      return {
        ok: true as const,
        status: "merged" as const,
        revision: nextRevision,
        mergedFields: mergeResult.appliedFields,
        form: updated,
      };
    }

    const changed = diffFormFields(existing, incoming);
    const nextFieldRevisions = applyFormFieldRevisions(
      existing.fieldRevisions,
      changed,
      nextRevision,
      existing.revision,
    );

    await ctx.db.patch(args.formId, {
      settings: args.settings,
      status: nextStatus,
      revision: nextRevision,
      fieldRevisions: nextFieldRevisions,
      lastOperationId: args.operationId,
      updatedAt: now,
      publishedAt:
        nextStatus === "published"
          ? existing.publishedAt ?? now
          : existing.publishedAt,
    });

    await recordSyncReceipt(ctx, {
      ownerId,
      opId: args.operationId,
      entityType: "form",
      entityId: args.formId,
      resultingRevision: nextRevision,
      createdAt: now,
    });

    const updated = await ctx.db.get(args.formId);
    return {
      ok: true as const,
      status: "applied" as const,
      revision: nextRevision,
      form: updated,
    };
  },
});

/**
 * Delete a form owned by the signed-in user along with its responses and stale checkpoint reference.
 */
export const deleteForm = mutation({
  args: {
    formId: v.id("forms"),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    const ownerId = await requireOwnerId(ctx);
    const receipt = await findSyncReceipt(ctx, ownerId, args.operationId);
    if (receipt) {
      return {
        ok: true as const,
        status: "deduplicated" as const,
      };
    }

    const existing = await ctx.db.get(args.formId);
    if (!existing) {
      return {
        ok: true as const,
        status: "already_deleted" as const,
      };
    }
    if (existing.ownerId !== ownerId) {
      throw new Error("Form not found or access denied");
    }

    const now = Date.now();

    for await (const resp of ctx.db
      .query("responses")
      .withIndex("by_owner_and_form", (q) =>
        q.eq("ownerId", ownerId).eq("formId", args.formId),
      )) {
      await ctx.db.delete(resp._id);
    }

    for await (const presence of ctx.db
      .query("formPresence")
      .withIndex("by_owner_and_form", (q) =>
        q.eq("ownerId", ownerId).eq("formId", args.formId),
      )) {
      await ctx.db.delete(presence._id);
    }

    const checkpoint = await ctx.db
      .query("resumeCheckpoints")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .unique();

    if (checkpoint && checkpoint.activeFormId === args.formId) {
      await ctx.db.patch(checkpoint._id, {
        activeFormId: undefined,
        activeLocalFormId: undefined,
        activeResponseId: undefined,
        currentSectionId: undefined,
        currentSectionIndex: undefined,
        activeQuestionId: undefined,
        selectedFieldId: undefined,
        route: "/dashboard",
        mode: "dashboard",
        updatedAt: now,
      });
    }

    await ctx.db.delete(args.formId);
    await recordSyncReceipt(ctx, {
      ownerId,
      opId: args.operationId,
      entityType: "form",
      entityId: args.formId,
      resultingRevision: existing.revision,
      createdAt: now,
    });

    return {
      ok: true as const,
      status: "deleted" as const,
    };
  },
});

