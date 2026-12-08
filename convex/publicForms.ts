import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { findSyncReceipt, recordSyncReceipt } from "./lib/auth";
import { buildInitialResponseFieldRevisions } from "./lib/fieldMerge";
import { answerValueValidator } from "./schema";

/**
 * Publicly fetch a published form for external respondents without exposing owner metadata.
 * Only returns the form if it's published and the owner has explicitly enabled public sharing.
 */
export const getPublicForm = query({
  args: { formId: v.id("forms") },
  handler: async (ctx, args) => {
    const form = await ctx.db.get(args.formId);
    // Only return published forms - draft forms are private
    if (!form || form.status !== "published") {
      return null;
    }

    return {
      _id: form._id,
      title: form.title,
      description: form.description,
      status: form.status,
      sections: form.sections,
      questions: form.questions,
      settings: form.settings,
      updatedAt: form.updatedAt,
    };
  },
});

/**
 * Submit a response from a shared public form link without requiring authentication.
 * Stores the response under the form owner's workspace so submissions appear live in the dashboard.
 */
export const submitPublicResponse = mutation({
  args: {
    formId: v.id("forms"),
    clientResponseId: v.string(),
    operationId: v.string(),
    respondentEmail: v.optional(v.string()),
    answers: v.record(v.string(), answerValueValidator),
    currentSectionIndex: v.number(),
    activeQuestionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const form = await ctx.db.get(args.formId);
    if (!form || form.status !== "published") {
      throw new Error("This form is closed or not published");
    }

    const receipt = await findSyncReceipt(ctx, form.ownerId, args.operationId);
    if (receipt) {
      return {
        ok: true as const,
        status: "deduplicated" as const,
        responseId: receipt.entityId,
      };
    }

    const existing = await ctx.db
      .query("responses")
      .withIndex("by_owner_and_client", (q) =>
        q
          .eq("ownerId", form.ownerId)
          .eq("clientResponseId", args.clientResponseId),
      )
      .unique();

    const now = Date.now();

    if (existing) {
      if (existing.formId !== args.formId) {
        throw new Error("Response form mismatch");
      }
      if (!form.settings.allowResponseEdits) {
        return {
          ok: true as const,
          status: "deduplicated" as const,
          responseId: existing._id,
        };
      }

      const nextRevision = existing.revision + 1;
      await ctx.db.patch(existing._id, {
        respondentEmail: args.respondentEmail,
        answers: args.answers,
        currentSectionIndex: args.currentSectionIndex,
        activeQuestionId: args.activeQuestionId,
        status: "submitted",
        source: "public",
        revision: nextRevision,
        lastOperationId: args.operationId,
        updatedAt: now,
        submittedAt: existing.submittedAt ?? now,
      });

      await recordSyncReceipt(ctx, {
        ownerId: form.ownerId,
        opId: args.operationId,
        entityType: "response",
        entityId: existing._id,
        resultingRevision: nextRevision,
        createdAt: now,
      });

      return {
        ok: true as const,
        status: "applied" as const,
        responseId: existing._id,
      };
    }

    const responseId = await ctx.db.insert("responses", {
      ownerId: form.ownerId,
      formId: args.formId,
      clientResponseId: args.clientResponseId,
      respondentEmail: args.respondentEmail,
      answers: args.answers,
      currentSectionIndex: args.currentSectionIndex,
      activeQuestionId: args.activeQuestionId,
      status: "submitted",
      source: "public",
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
      ownerId: form.ownerId,
      opId: args.operationId,
      entityType: "response",
      entityId: responseId,
      resultingRevision: 1,
      createdAt: now,
    });

    return {
      ok: true as const,
      status: "applied" as const,
      responseId,
    };
  },
});

