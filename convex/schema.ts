import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const questionTypeValidator = v.union(
  v.literal("short_text"),
  v.literal("paragraph"),
  v.literal("email"),
  v.literal("number"),
  v.literal("date"),
  v.literal("dropdown"),
  v.literal("single_choice"),
  v.literal("multiple_choice"),
  v.literal("rating"),
  v.literal("file_upload"),
);

export const sectionValidator = v.object({
  id: v.string(),
  title: v.string(),
  description: v.optional(v.string()),
});

export const questionValidator = v.object({
  id: v.string(),
  sectionId: v.string(),
  type: questionTypeValidator,
  title: v.string(),
  description: v.optional(v.string()),
  required: v.boolean(),
  placeholder: v.optional(v.string()),
  options: v.optional(v.array(v.string())),
  min: v.optional(v.number()),
  max: v.optional(v.number()),
  step: v.optional(v.number()),
});

export const formSettingsValidator = v.object({
  themeColor: v.string(),
  collectEmail: v.boolean(),
  showProgressBar: v.boolean(),
  allowResponseEdits: v.boolean(),
});

export const fileMetadataValidator = v.object({
  name: v.string(),
  size: v.number(),
  type: v.string(),
  lastModified: v.number(),
});

export const answerValueValidator = v.union(
  v.string(),
  v.number(),
  v.array(v.string()),
  v.null(),
  fileMetadataValidator,
);

export const appModeValidator = v.union(
  v.literal("dashboard"),
  v.literal("edit"),
  v.literal("preview"),
  v.literal("respond"),
  v.literal("settings"),
  v.literal("responses"),
);

export default defineSchema({
  forms: defineTable({
    ownerId: v.string(),
    clientId: v.optional(v.string()),
    title: v.string(),
    description: v.string(),
    status: v.union(v.literal("draft"), v.literal("published")),
    sections: v.array(sectionValidator),
    questions: v.array(questionValidator),
    settings: formSettingsValidator,
    revision: v.number(),
    fieldRevisions: v.optional(v.record(v.string(), v.number())),
    lastOperationId: v.optional(v.string()),
    updatedAt: v.number(),
    publishedAt: v.optional(v.number()),
  })
    .index("by_owner_and_updated", ["ownerId", "updatedAt"])
    .index("by_owner_and_client", ["ownerId", "clientId"]),

  responses: defineTable({
    ownerId: v.string(),
    formId: v.id("forms"),
    clientResponseId: v.optional(v.string()),
    respondentEmail: v.optional(v.string()),
    answers: v.record(v.string(), answerValueValidator),
    currentSectionIndex: v.number(),
    activeQuestionId: v.optional(v.string()),
    status: v.union(v.literal("draft"), v.literal("submitted")),
    source: v.optional(v.union(v.literal("owner"), v.literal("public"))),
    revision: v.number(),
    fieldRevisions: v.optional(v.record(v.string(), v.number())),
    lastOperationId: v.optional(v.string()),
    startedAt: v.number(),
    updatedAt: v.number(),
    submittedAt: v.optional(v.number()),
  })
    .index("by_owner_and_form", ["ownerId", "formId"])
    .index("by_owner_and_updated", ["ownerId", "updatedAt"])
    .index("by_owner_and_client", ["ownerId", "clientResponseId"]),

  resumeCheckpoints: defineTable({
    ownerId: v.string(),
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
    updatedAt: v.number(),
  }).index("by_owner", ["ownerId"]),

  syncReceipts: defineTable({
    ownerId: v.string(),
    opId: v.string(),
    entityType: v.union(
      v.literal("form"),
      v.literal("response"),
      v.literal("checkpoint"),
    ),
    entityId: v.string(),
    resultingRevision: v.number(),
    createdAt: v.number(),
  }).index("by_owner_and_op", ["ownerId", "opId"]),

  formPresence: defineTable({
    ownerId: v.string(),
    formId: v.id("forms"),
    deviceId: v.string(),
    mode: appModeValidator,
    deviceLabel: v.optional(v.string()),
    lastSeenAt: v.number(),
  })
    .index("by_owner_and_form", ["ownerId", "formId"])
    .index("by_owner_form_device", ["ownerId", "formId", "deviceId"]),
});

