/// <reference types="vite/client" />
import "fake-indexeddb/auto";
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import {
  getLocalForm,
  listLocalForms,
  saveLocalForm,
} from "../src/shared/storage/indexedDb";
import {
  enqueueSyncOperation,
  flushSyncQueue,
  resolveSyncConflict,
} from "../src/shared/sync/syncQueue";
import {
  computeFormChangedFields,
  computeResponseChangedFields,
  pickFormSnapshot,
  pickResponseSnapshot,
} from "../src/shared/sync/fieldMerge";

const modules = import.meta.glob("./**/*.ts");

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, val: string) => {
      map.set(key, String(val));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => map.clear(),
  };
}

function makeFakeWindow() {
  const storage = createMemoryStorage();
  (globalThis as unknown as { window: Record<string, unknown> }).window = {
    indexedDB: globalThis.indexedDB,
    localStorage: storage,
  };
}

function createConvexClientAdapter(
  asUser: ReturnType<ReturnType<typeof convexTest>["withIdentity"]>,
) {
  const runMutation = asUser.mutation as unknown as (
    fn: unknown,
    args: Record<string, unknown>,
  ) => Promise<unknown>;
  const runQuery = asUser.query as unknown as (
    fn: unknown,
    args: Record<string, unknown>,
  ) => Promise<unknown>;
  return {
    mutation: (fn: unknown, args: Record<string, unknown>) => runMutation(fn, args),
    query: (fn: unknown, args: Record<string, unknown>) => runQuery(fn, args),
  };
}

interface ConflictPayload {
  entityType: "form" | "response";
  entityLocalId: string;
  convexId: string | null;
  operationId: string;
  baseRevision: number;
  serverRevision: number;
  localSnapshot: Record<string, unknown>;
  serverVersion: { _id: string; revision: number; title?: string };
}

const sampleSections = [{ id: "sec-1", title: "Section 1", description: "" }];
const sampleQuestions = [
  {
    id: "q-1",
    sectionId: "sec-1",
    type: "short_text" as const,
    title: "Your name",
    description: "",
    required: true,
    placeholder: "",
  },
];
const sampleSettings = {
  themeColor: "#2f6f5e",
  collectEmail: true,
  showProgressBar: true,
  allowResponseEdits: true,
};

describe("FormFlow StateSync backend & Test 7 conflict resolution", () => {
  beforeEach(() => {
    makeFakeWindow();
  });

  it("enforces owner access and deduplicates retries via operationId", async () => {
    const t = convexTest(schema, modules);
    const userA = t.withIdentity({ tokenIdentifier: "clerk|user-a" });
    const userB = t.withIdentity({ tokenIdentifier: "clerk|user-b" });

    const created = await userA.mutation(api.forms.createForm, {
      operationId: "op-create-1",
      clientId: "local-form-1",
      title: "Form A",
      description: "Desc",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    expect(created.ok).toBe(true);
    expect(created.revision).toBe(1);

    // Retry with same operationId should deduplicate without creating a second form
    const retried = await userA.mutation(api.forms.createForm, {
      operationId: "op-create-1",
      clientId: "local-form-1",
      title: "Form A",
      description: "Desc",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    expect(retried.status).toBe("deduplicated");
    const formsA = await userA.query(api.forms.listForms, {});
    expect(formsA).toHaveLength(1);

    // User B cannot access or mutate User A's form
    const stolenRead = await userB.query(api.forms.getForm, {
      formId: created.form!._id,
    });
    expect(stolenRead).toBeNull();
    await expect(
      userB.mutation(api.forms.updateForm, {
        formId: created.form!._id,
        operationId: "op-steal",
        baseRevision: 1,
        title: "Hacked",
        description: "",
        status: "draft",
        sections: sampleSections,
        questions: sampleQuestions,
        settings: sampleSettings,
      }),
    ).rejects.toThrow();
  });

  it("detects Test 7 stale-revision conflict and resolves all 3 choices cleanly", async () => {
    const t = convexTest(schema, modules);
    const ownerId = "clerk|user-sync";
    const asOwner = t.withIdentity({ tokenIdentifier: ownerId });
    const client = createConvexClientAdapter(asOwner);

    // Start form at v1, bump to v3 (simulating shared baseline across Browser A & B)
    const created = await asOwner.mutation(api.forms.createForm, {
      operationId: "op-c1",
      title: "Initial Form",
      description: "Base description",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    const formId = created.form!._id;

    await asOwner.mutation(api.forms.updateForm, {
      formId,
      operationId: "op-u2",
      baseRevision: 1,
      title: "Initial Form v2",
      description: "Base description",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    const v3 = await asOwner.mutation(api.forms.updateForm, {
      formId,
      operationId: "op-u3",
      baseRevision: 2,
      title: "Initial Form v3",
      description: "Base description",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    expect(v3.revision).toBe(3);

    // Browser B (online) edits title to "Cloud Title v4" -> server becomes v4
    const v4 = await asOwner.mutation(api.forms.updateForm, {
      formId,
      operationId: "op-b-v4",
      baseRevision: 3,
      title: "Cloud Title v4",
      description: "Base description",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    expect(v4.ok).toBe(true);
    expect(v4.revision).toBe(4);

    // Browser A (was offline at baseRevision: 3) queues "Device Title Offline"
    await saveLocalForm({
      _id: formId,
      localId: formId,
      ownerId,
      title: "Device Title Offline",
      description: "Base description",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
      revision: 3,
      cloudRevision: 3,
      updatedAt: Date.now(),
      dirty: true,
    });
    await enqueueSyncOperation({
      ownerId,
      entityType: "update_form",
      entityLocalId: formId,
      convexId: formId,
      baseRevision: 3,
      label: "Edit offline",
      payload: {
        title: "Device Title Offline",
        description: "Base description",
        status: "draft",
        sections: sampleSections,
        questions: sampleQuestions,
        settings: sampleSettings,
      },
    });

    // Browser A reconnects -> flushSyncQueue detects conflict (base 3 !== server 4)
    let capturedConflict: ConflictPayload | null = null;
    const flushRes = await flushSyncQueue({
      convex: client,
      ownerId,
      onStatusChange: undefined,
      onEntitySynced: undefined,
      onConflict: (c: ConflictPayload) => {
        capturedConflict = c;
      },
    });
    if ("error" in flushRes && flushRes.error) throw flushRes.error;

    expect(flushRes.conflict).toBe(true);
    expect(capturedConflict).not.toBeNull();
    expect(capturedConflict!.baseRevision).toBe(3);
    expect(capturedConflict!.serverRevision).toBe(4);
    expect(capturedConflict!.serverVersion.title).toBe("Cloud Title v4");

    // Choice 1: "save-both" -> keeps "Cloud Title v4" at v4 & creates "Device Title Offline (Device Copy)"
    const saveBothRes = await resolveSyncConflict({
      convex: client,
      ownerId,
      conflict: capturedConflict!,
      choice: "save-both",
    });
    expect(saveBothRes.resolved).toBe(true);

    const formsAfterSaveBoth = await asOwner.query(api.forms.listForms, {});
    expect(formsAfterSaveBoth).toHaveLength(2);
    expect(formsAfterSaveBoth.map((f) => f.title).sort()).toEqual([
      "Cloud Title v4",
      "Device Title Offline (Device Copy)",
    ]);

    // Choice 2: Trigger another stale conflict at base 3 vs server 4, then pick "keep-local" -> pushes v5
    await enqueueSyncOperation({
      ownerId,
      entityType: "update_form",
      entityLocalId: formId,
      convexId: formId,
      baseRevision: 3,
      label: "Edit offline 2",
      payload: {
        title: "Device Wins v5",
        description: "Base description",
        status: "draft",
        sections: sampleSections,
        questions: sampleQuestions,
        settings: sampleSettings,
      },
    });
    let conflict2: ConflictPayload | null = null;
    await flushSyncQueue({
      convex: client,
      ownerId,
      onStatusChange: undefined,
      onEntitySynced: undefined,
      onConflict: (c: ConflictPayload) => {
        conflict2 = c;
      },
    });
    expect(conflict2).not.toBeNull();

    await resolveSyncConflict({
      convex: client,
      ownerId,
      conflict: conflict2!,
      choice: "keep-local",
    });
    const afterKeepLocal = await asOwner.query(api.forms.getForm, { formId });
    expect(afterKeepLocal?.title).toBe("Device Wins v5");
    expect(afterKeepLocal?.revision).toBe(5);

    // Choice 3: Trigger stale conflict vs v5, then pick "use-cloud" -> discards local & restores "Device Wins v5"
    await enqueueSyncOperation({
      ownerId,
      entityType: "update_form",
      entityLocalId: formId,
      convexId: formId,
      baseRevision: 4,
      label: "Edit offline 3",
      payload: {
        title: "Should Be Discarded",
        description: "Base description",
        status: "draft",
        sections: sampleSections,
        questions: sampleQuestions,
        settings: sampleSettings,
      },
    });
    let conflict3: ConflictPayload | null = null;
    await flushSyncQueue({
      convex: client,
      ownerId,
      onStatusChange: undefined,
      onEntitySynced: undefined,
      onConflict: (c: ConflictPayload) => {
        conflict3 = c;
      },
    });
    expect(conflict3).not.toBeNull();

    await resolveSyncConflict({
      convex: client,
      ownerId,
      conflict: conflict3!,
      choice: "use-cloud",
    });
    const localAfterCloud = await getLocalForm(formId);
    expect(localAfterCloud?.title).toBe("Device Wins v5");
    expect(localAfterCloud?.dirty).toBe(false);
    const localForms = await listLocalForms(ownerId);
    expect(localForms.length).toBeGreaterThanOrEqual(1);
  });

  it("saves response drafts, submits, and cleans up via deleteForm", async () => {
    const t = convexTest(schema, modules);
    const asOwner = t.withIdentity({ tokenIdentifier: "clerk|resp-owner" });

    const created = await asOwner.mutation(api.forms.createForm, {
      operationId: "op-rf1",
      title: "Survey",
      description: "",
      status: "published",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    const formId = created.form!._id;

    const draft = await asOwner.mutation(api.responses.saveResponseDraft, {
      formId,
      clientResponseId: "local-resp-1",
      operationId: "op-rd1",
      baseRevision: 0,
      answers: { "q-1": "Ada" },
      currentSectionIndex: 0,
    });
    expect(draft.ok).toBe(true);
    expect(draft.response?.status).toBe("draft");

    const submitted = await asOwner.mutation(api.responses.submitResponse, {
      formId,
      responseId: draft.response!._id,
      operationId: "op-rs1",
      baseRevision: 1,
      answers: { "q-1": "Ada Lovelace" },
      currentSectionIndex: 0,
    });
    expect(submitted.ok).toBe(true);
    expect(submitted.response?.status).toBe("submitted");

    await asOwner.mutation(api.resumeState.saveCheckpoint, {
      activeFormId: formId,
      route: `/forms/${formId}/edit`,
      mode: "edit",
      currentSectionId: "sec-1",
      currentSectionIndex: 0,
      activeQuestionId: "q-1",
      activeFieldKey: "q-desc-q-1",
      selectedFieldId: "q-1",
      openEditorPanel: "toolbox",
      deviceId: "device-A",
    });
    const savedCp = await asOwner.query(api.resumeState.getCheckpoint, {});
    expect(savedCp?.activeFieldKey).toBe("q-desc-q-1");
    expect(savedCp?.selectedFieldId).toBe("q-1");
    expect(savedCp?.deviceId).toBe("device-A");

    await asOwner.mutation(api.forms.deleteForm, {
      formId,
      operationId: "op-del-1",
    });

    const deletedForm = await asOwner.query(api.forms.getForm, { formId });
    expect(deletedForm).toBeNull();
    const remainingResponses = await asOwner.query(
      api.responses.listResponsesByForm,
      { formId },
    );
    expect(remainingResponses).toHaveLength(0);
    const checkpoint = await asOwner.query(api.resumeState.getCheckpoint, {});
    expect(checkpoint?.mode).toBe("dashboard");
    expect(checkpoint?.activeFormId).toBeUndefined();
  });

  it("auto-merges edits to different questions and triggers conflict only on same-question edits", async () => {
    const t = convexTest(schema, modules);
    const asUser = t.withIdentity({ tokenIdentifier: "clerk|merge-owner" });
    const client = createConvexClientAdapter(asUser);

    const q1 = { ...sampleQuestions[0] };
    const q2 = {
      id: "q-2",
      sectionId: "sec-1",
      type: "short_text" as const,
      title: "Your role",
      description: "",
      required: false,
      placeholder: "",
    };

    const created = await asUser.mutation(api.forms.createForm, {
      operationId: "op-m-create",
      title: "Team Intake",
      description: "",
      status: "draft",
      sections: sampleSections,
      questions: [q1, q2],
      settings: sampleSettings,
    });
    const form = created.form!;
    const baseRev = form.revision;
    const baseSnap = pickFormSnapshot(form);

    // Device B (online) edits Question 2 -> becomes v2
    const deviceBUpdate = await asUser.mutation(api.forms.updateForm, {
      formId: form._id,
      operationId: "op-m-devb",
      baseRevision: baseRev,
      title: form.title,
      description: form.description,
      status: form.status,
      sections: form.sections,
      questions: [q1, { ...q2, title: "Department / Role (Device B)" }],
      settings: form.settings,
      changedFields: ["q:q-2"],
    });
    expect(deviceBUpdate.ok).toBe(true);
    expect(deviceBUpdate.revision).toBe(2);

    // Device A (was offline at baseRevision=1) edits Question 1 only
    const localFormA = {
      ...form,
      localId: form._id,
      questions: [{ ...q1, title: "Full Name (Device A)" }, q2],
      cloudRevision: baseRev,
      dirty: true,
    };
    await saveLocalForm(localFormA);
    const changedA = computeFormChangedFields(baseSnap, localFormA);
    expect(changedA).toEqual(["q:q-1"]);

    await enqueueSyncOperation({
      ownerId: "clerk|merge-owner",
      entityType: "update_form",
      entityLocalId: form._id,
      convexId: form._id,
      baseRevision: baseRev,
      payload: {
        title: localFormA.title,
        description: localFormA.description,
        status: localFormA.status,
        sections: localFormA.sections,
        questions: localFormA.questions,
        settings: localFormA.settings,
        changedFields: changedA,
      },
    });

    const syncedEvents: Array<{ merged?: boolean; mergedFields?: string[] }> = [];
    let unexpectedConflict: ConflictPayload | null = null;
    const flushMerged = await flushSyncQueue({
      convex: client,
      ownerId: "clerk|merge-owner",
      onEntitySynced: (ev) => syncedEvents.push(ev),
      onConflict: (c) => {
        unexpectedConflict = c;
      },
    });
    if ("error" in flushMerged && flushMerged.error) throw flushMerged.error;

    expect(flushMerged.conflict).toBeUndefined();
    expect(unexpectedConflict).toBeNull();
    expect(syncedEvents[0]?.merged).toBe(true);
    expect(syncedEvents[0]?.mergedFields).toEqual(["q:q-1"]);

    const afterMerge = await asUser.query(api.forms.getForm, { formId: form._id });
    expect(afterMerge?.revision).toBe(3);
    expect(afterMerge?.questions.find((q) => q.id === "q-1")?.title).toBe(
      "Full Name (Device A)",
    );
    expect(afterMerge?.questions.find((q) => q.id === "q-2")?.title).toBe(
      "Department / Role (Device B)",
    );

    // Now simulate BOTH devices editing Question 1 from stale v1 -> must conflict!
    const conflictingA = {
      ...localFormA,
      questions: [{ ...q1, title: "Stale Q1 from A" }, q2],
    };
    await enqueueSyncOperation({
      ownerId: "clerk|merge-owner",
      entityType: "update_form",
      entityLocalId: form._id,
      convexId: form._id,
      baseRevision: 1,
      queuedOffline: true,
      payload: {
        title: conflictingA.title,
        description: conflictingA.description,
        status: conflictingA.status,
        sections: conflictingA.sections,
        questions: conflictingA.questions,
        settings: conflictingA.settings,
        changedFields: ["q:q-1"],
      },
    });

    let detectedConflict: (ConflictPayload & { conflictingFields?: string[] }) | null = null;
    const flushConflict = await flushSyncQueue({
      convex: client,
      ownerId: "clerk|merge-owner",
      onConflict: (c) => {
        detectedConflict = c;
      },
    });
    expect(flushConflict.conflict).toBe(true);
    expect(detectedConflict?.conflictingFields).toEqual(["q:q-1"]);
  });

  it("auto-merges non-overlapping response answers and conflicts on same-answer edits", async () => {
    const t = convexTest(schema, modules);
    const asUser = t.withIdentity({ tokenIdentifier: "clerk|resp-merge" });

    const created = await asUser.mutation(api.forms.createForm, {
      operationId: "op-rm-f1",
      title: "Feedback",
      description: "",
      status: "published",
      sections: sampleSections,
      questions: [
        ...sampleQuestions,
        {
          id: "q-2",
          sectionId: "sec-1",
          type: "short_text",
          title: "Comments",
          description: "",
          required: false,
          placeholder: "",
        },
      ],
      settings: sampleSettings,
    });
    const formId = created.form!._id;

    const initialDraft = await asUser.mutation(api.responses.saveResponseDraft, {
      formId,
      clientResponseId: "resp-merge-1",
      operationId: "op-rm-d1",
      baseRevision: 0,
      answers: { "q-1": "Alice" },
      currentSectionIndex: 0,
    });
    const draft = initialDraft.response!;
    const draftSnap = pickResponseSnapshot(draft);

    // Device B answers q-2 -> v2
    const bSave = await asUser.mutation(api.responses.saveResponseDraft, {
      formId,
      responseId: draft._id,
      operationId: "op-rm-d2",
      baseRevision: 1,
      answers: { "q-1": "Alice", "q-2": "Great experience" },
      currentSectionIndex: 0,
      changedFields: ["ans:q-2"],
    });
    expect(bSave.ok).toBe(true);
    expect(bSave.revision).toBe(2);

    // Device A offline from v1 edits q-1 only -> auto-merges onto v2 -> v3
    const changedA = computeResponseChangedFields(draftSnap, {
      ...draft,
      answers: { "q-1": "Alice Smith" },
    });
    expect(changedA).toEqual(["ans:q-1"]);

    const aMerge = await asUser.mutation(api.responses.saveResponseDraft, {
      formId,
      responseId: draft._id,
      operationId: "op-rm-d3",
      baseRevision: 1,
      answers: { "q-1": "Alice Smith" },
      currentSectionIndex: 0,
      changedFields: changedA,
    });
    expect(aMerge.ok).toBe(true);
    expect(aMerge.status).toBe("merged");
    expect(aMerge.response?.answers).toEqual({
      "q-1": "Alice Smith",
      "q-2": "Great experience",
    });

    // Offline edit from stale v1 touching q-2 conflicts
    const aConflict = await asUser.mutation(api.responses.saveResponseDraft, {
      formId,
      responseId: draft._id,
      operationId: "op-rm-d4",
      baseRevision: 1,
      answers: { "q-1": "Alice", "q-2": "Needs work" },
      currentSectionIndex: 0,
      changedFields: ["ans:q-2"],
    });
    expect(aConflict.ok).toBe(false);
    expect(aConflict.status).toBe("conflict");
  });

  it("tracks live form presence across devices and clears on leave", async () => {
    const t = convexTest(schema, modules);
    const asOwner = t.withIdentity({ tokenIdentifier: "clerk|presence-owner" });

    const created = await asOwner.mutation(api.forms.createForm, {
      operationId: "op-p-f1",
      title: "Presence Form",
      description: "",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    const formId = created.form!._id;

    await asOwner.mutation(api.presence.heartbeat, {
      formId,
      deviceId: "device-laptop",
      mode: "edit",
      deviceLabel: "Mac",
    });
    await asOwner.mutation(api.presence.heartbeat, {
      formId,
      deviceId: "device-phone",
      mode: "respond",
      deviceLabel: "Mobile",
    });

    const activeTwo = await asOwner.query(api.presence.listActiveDevices, {
      formId,
    });
    expect(activeTwo).toHaveLength(2);

    await asOwner.mutation(api.presence.leave, {
      formId,
      deviceId: "device-phone",
    });

    const activeOne = await asOwner.query(api.presence.listActiveDevices, {
      formId,
    });
    expect(activeOne).toHaveLength(1);
    expect(activeOne[0]?.deviceId).toBe("device-laptop");
  });

  it("exposes published forms publicly without ownerId and surfaces public submissions on the dashboard", async () => {
    const t = convexTest(schema, modules);
    const asOwner = t.withIdentity({ tokenIdentifier: "clerk|pub-owner" });

    const created = await asOwner.mutation(api.forms.createForm, {
      operationId: "op-pub-f1",
      title: "Event RSVP",
      description: "Public RSVP form",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    const formId = created.form!._id;

    // Draft form should not be accessible publicly
    const hiddenDraft = await t.query(api.publicForms.getPublicForm, {
      formId,
    });
    expect(hiddenDraft).toBeNull();

    // Publish form -> becomes visible publicly without leaking ownerId
    await asOwner.mutation(api.forms.updateForm, {
      formId,
      operationId: "op-pub-f2",
      baseRevision: 1,
      title: "Event RSVP",
      description: "Public RSVP form",
      status: "published",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });

    const publicForm = await t.query(api.publicForms.getPublicForm, { formId });
    expect(publicForm?.title).toBe("Event RSVP");
    expect((publicForm as Record<string, unknown>)?.ownerId).toBeUndefined();

    // Unauthenticated public respondent submits twice (same operationId deduplicates)
    const sub1 = await t.mutation(api.publicForms.submitPublicResponse, {
      formId,
      clientResponseId: "pub-resp-1",
      operationId: "pub-op-1",
      respondentEmail: "guest@example.com",
      answers: { "q-1": "Grace Hopper" },
      currentSectionIndex: 0,
    });
    expect(sub1.ok).toBe(true);

    const dup = await t.mutation(api.publicForms.submitPublicResponse, {
      formId,
      clientResponseId: "pub-resp-1",
      operationId: "pub-op-1",
      respondentEmail: "guest@example.com",
      answers: { "q-1": "Grace Hopper" },
      currentSectionIndex: 0,
    });
    expect(dup.status).toBe("deduplicated");

    const counts = await asOwner.query(
      api.responses.getSubmissionCountsByOwner,
      {},
    );
    expect(counts[String(formId)]).toBe(1);

    const responses = await asOwner.query(api.responses.listResponsesByForm, {
      formId,
    });
    expect(responses).toHaveLength(1);
    expect(responses[0]?.source).toBe("public");
    expect(responses[0]?.answers["q-1"]).toBe("Grace Hopper");
  });

  it("syncs helper text, placeholder, and newly added sections cleanly across online devices", async () => {
    const t = convexTest(schema, modules);
    const ownerId = "clerk|live-sync-owner";
    const asOwner = t.withIdentity({ tokenIdentifier: ownerId });
    const client = createConvexClientAdapter(asOwner);

    const created = await asOwner.mutation(api.forms.createForm, {
      operationId: "op-ls-create",
      title: "Live Form",
      description: "",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    const form = created.form!;
    const snap1 = pickFormSnapshot(form);

    // Device A adds a new section and edits helper text + placeholder on q-1
    const nextSections = [
      ...form.sections,
      { id: "sec-2", title: "Follow-up", description: "Extra notes" },
    ];
    const nextQuestions = [
      {
        ...form.questions[0],
        description: "Enter full legal name",
        placeholder: "Jane Doe",
      },
    ];
    const edited = {
      ...form,
      localId: form._id,
      sections: nextSections,
      questions: nextQuestions,
    };
    const changed = computeFormChangedFields(snap1, edited);
    expect(changed).toEqual(["sections", "q:q-1"]);

    await enqueueSyncOperation({
      ownerId,
      entityType: "update_form",
      entityLocalId: form._id,
      convexId: form._id,
      baseRevision: form.revision,
      payload: {
        title: edited.title,
        description: edited.description,
        status: edited.status,
        sections: edited.sections,
        questions: edited.questions,
        settings: edited.settings,
        changedFields: changed,
      },
    });

    const flushRes = await flushSyncQueue({
      convex: client,
      ownerId,
    });
    expect(flushRes.processed).toBe(1);

    // Device B reads live cloud state
    const onDeviceB = await asOwner.query(api.forms.getForm, {
      formId: form._id,
    });
    expect(onDeviceB?.sections).toHaveLength(2);
    expect(onDeviceB?.sections[1]?.title).toBe("Follow-up");
    expect(onDeviceB?.questions[0]?.description).toBe("Enter full legal name");
    expect(onDeviceB?.questions[0]?.placeholder).toBe("Jane Doe");
  });

  it("adapts latest changes across 3 online devices without triggering conflict dialogs", async () => {
    const t = convexTest(schema, modules);
    const ownerId = "clerk|three-devices";
    const asOwner = t.withIdentity({ tokenIdentifier: ownerId });
    const client = createConvexClientAdapter(asOwner);

    const created = await asOwner.mutation(api.forms.createForm, {
      operationId: "op-3d-create",
      title: "3-Device Form",
      description: "",
      status: "draft",
      sections: sampleSections,
      questions: sampleQuestions,
      settings: sampleSettings,
    });
    const form = created.form!;
    const baseSnap = pickFormSnapshot(form);

    // Device A (online) edits Q1 title -> v2
    const devA = await asOwner.mutation(api.forms.updateForm, {
      formId: form._id,
      operationId: "op-3d-a",
      baseRevision: 1,
      title: form.title,
      description: form.description,
      status: form.status,
      sections: form.sections,
      questions: [{ ...form.questions[0], title: "Name (Device A)" }],
      settings: form.settings,
      changedFields: ["q:q-1"],
      preferLatest: true,
    });
    expect(devA.ok).toBe(true);
    expect(devA.revision).toBe(2);

    // Device B (also online at stale baseRevision: 1) edits Q1 -> adapts cleanly without conflict!
    const editedB = {
      ...form,
      localId: form._id,
      questions: [{ ...form.questions[0], title: "Name (Device B Latest)" }],
    };
    await enqueueSyncOperation({
      ownerId,
      entityType: "update_form",
      entityLocalId: form._id,
      convexId: form._id,
      baseRevision: 1,
      payload: {
        title: editedB.title,
        description: editedB.description,
        status: editedB.status,
        sections: editedB.sections,
        questions: editedB.questions,
        settings: editedB.settings,
        changedFields: computeFormChangedFields(baseSnap, editedB),
      },
    });

    let conflictTriggered = false;
    const flushB = await flushSyncQueue({
      convex: client,
      ownerId,
      onConflict: () => {
        conflictTriggered = true;
      },
    });
    expect(conflictTriggered).toBe(false);
    expect(flushB.conflict).toBeUndefined();

    // Device C (also online at stale baseRevision: 1) toggles settings -> adapts cleanly -> v4
    const devC = await asOwner.mutation(api.forms.saveFormSettings, {
      formId: form._id,
      operationId: "op-3d-c",
      baseRevision: 1,
      settings: { ...form.settings, showProgressBar: false },
      status: "published",
      preferLatest: true,
    });
    expect(devC.ok).toBe(true);

    const latest = await asOwner.query(api.forms.getForm, { formId: form._id });
    expect(latest?.questions[0]?.title).toBe("Name (Device B Latest)");
    expect(latest?.status).toBe("published");
    expect(latest?.settings.showProgressBar).toBe(false);
  });
});
