import { api } from "../../../convex/_generated/api";
import { pickFormSnapshot, pickResponseSnapshot } from "./fieldMerge";
import {
  appendActionHistory,
  deleteLocalForm,
  deleteLocalResponse,
  deleteQueuedOperation,
  getLocalForm,
  getLocalResponse,
  listLocalForms,
  listLocalResponses,
  listQueuedOperations,
  putQueuedOperation,
  saveLocalForm,
  saveLocalResponse,
} from "../storage/indexedDb";

const DEVICE_ID_KEY = "formflow_device_id";
const ID_MAP_KEY = "formflow_local_to_cloud_ids";
const inFlightOpIds = new Set();

export function isQueuedOperationInFlight(operationId) {
  return Boolean(operationId && inFlightOpIds.has(operationId));
}

export function createId(prefix = "id") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getDeviceId() {
  if (typeof window === "undefined") return "server";
  let id = window.localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = createId("device");
    window.localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

function getIdMap() {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(ID_MAP_KEY) || "{}");
  } catch {
    return {};
  }
}

export function resolveCloudId(localOrCloudId) {
  if (!localOrCloudId) return null;
  const map = getIdMap();
  return map[localOrCloudId] || localOrCloudId;
}

export function rememberCloudIdMapping(localId, cloudId) {
  if (typeof window === "undefined" || !localId || !cloudId) return;
  const map = getIdMap();
  map[localId] = cloudId;
  window.localStorage.setItem(ID_MAP_KEY, JSON.stringify(map));
}

export function isLocalOnlyId(id) {
  return (
    typeof id === "string" &&
    (id.startsWith("local-form-") || id.startsWith("local-resp-"))
  );
}

/**
 * Enqueue a mutation operation in IndexedDB.
 * Coalesces sequential pending updates for the same un-synced operation when safe,
 * preserving creation and submit boundaries.
 */
export async function enqueueSyncOperation({
  ownerId,
  entityType,
  entityLocalId,
  convexId,
  baseRevision,
  payload,
  label,
  queuedOffline,
}) {
  const queue = await listQueuedOperations(ownerId);

  // Coalesce consecutive unsent updates/drafts on the same entity so rapid typing
  // produces a single clean snapshot operation while keeping baseRevision intact.
  const canCoalesce =
    entityType === "update_form" ||
    entityType === "save_settings" ||
    entityType === "save_response_draft";

  const isOfflineNow =
    typeof queuedOffline === "boolean"
      ? queuedOffline
      : typeof navigator !== "undefined" && navigator.onLine === false;

  if (canCoalesce) {
    const lastForEntity = [...queue]
      .reverse()
      .find(
        (op) =>
          op.entityLocalId === entityLocalId &&
          op.entityType === entityType &&
          !inFlightOpIds.has(op.operationId),
      );
    if (lastForEntity) {
      const updatedOp = {
        ...lastForEntity,
        convexId: convexId || lastForEntity.convexId,
        payload,
        queuedOffline: Boolean(lastForEntity.queuedOffline || isOfflineNow),
        updatedAt: Date.now(),
      };
      await putQueuedOperation(updatedOp);
      return updatedOp;
    }
  }

  const operation = {
    operationId: createId("op"),
    ownerId,
    entityType,
    entityLocalId,
    convexId: convexId || null,
    baseRevision: typeof baseRevision === "number" ? baseRevision : 0,
    payload,
    queuedOffline: isOfflineNow,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    retryCount: 0,
    lastError: null,
  };

  await putQueuedOperation(operation);
  if (label) {
    await appendActionHistory(ownerId, {
      kind: "queue",
      label,
      detail: `Queued operation ${operation.operationId.slice(0, 12)}`,
    });
  }
  return operation;
}

function rebaseOpPayloadWithCloud(op, mergedCloudRecord) {
  if (!mergedCloudRecord || !Array.isArray(op.payload?.changedFields)) {
    return op.payload;
  }
  const changedSet = new Set(op.payload.changedFields);

  if (op.entityType === "update_form") {
    const changedQIds = new Set(
      op.payload.changedFields
        .filter((k) => k.startsWith("q:"))
        .map((k) => k.slice(2)),
    );
    const localQById = new Map(
      (op.payload.questions || []).map((q) => [q.id, q]),
    );
    const cloudQIds = new Set(
      (mergedCloudRecord.questions || []).map((q) => q.id),
    );
    const rebasedQuestions = [];
    for (const q of mergedCloudRecord.questions || []) {
      if (changedQIds.has(q.id)) {
        const localQ = localQById.get(q.id);
        if (localQ) rebasedQuestions.push(localQ);
      } else {
        rebasedQuestions.push(q);
      }
    }
    for (const q of op.payload.questions || []) {
      if (changedQIds.has(q.id) && !cloudQIds.has(q.id)) {
        rebasedQuestions.push(q);
      }
    }

    return {
      ...op.payload,
      title: changedSet.has("title")
        ? op.payload.title
        : mergedCloudRecord.title,
      description: changedSet.has("description")
        ? op.payload.description
        : mergedCloudRecord.description,
      status: changedSet.has("status")
        ? op.payload.status
        : mergedCloudRecord.status,
      settings: changedSet.has("settings")
        ? op.payload.settings
        : mergedCloudRecord.settings,
      sections: changedSet.has("sections")
        ? op.payload.sections
        : mergedCloudRecord.sections,
      questions:
        changedQIds.size > 0 ? rebasedQuestions : mergedCloudRecord.questions,
    };
  }

  if (
    op.entityType === "save_response_draft" ||
    op.entityType === "submit_response"
  ) {
    const mergedAnswers = { ...(mergedCloudRecord.answers || {}) };
    for (const key of op.payload.changedFields) {
      if (!key.startsWith("ans:")) continue;
      const qId = key.slice(4);
      if (
        op.payload.answers &&
        Object.prototype.hasOwnProperty.call(op.payload.answers, qId)
      ) {
        mergedAnswers[qId] = op.payload.answers[qId];
      } else {
        delete mergedAnswers[qId];
      }
    }
    return {
      ...op.payload,
      respondentEmail: changedSet.has("__email")
        ? op.payload.respondentEmail
        : mergedCloudRecord.respondentEmail,
      currentSectionIndex: changedSet.has("__section")
        ? op.payload.currentSectionIndex
        : mergedCloudRecord.currentSectionIndex,
      answers: mergedAnswers,
    };
  }

  return op.payload;
}

async function advanceSubsequentBaseRevisions(
  ownerId,
  entityLocalId,
  fromRevision,
  toRevision,
  newConvexId,
  completedOpId,
  completedType,
  mergedCloudRecord = null,
) {
  const remaining = await listQueuedOperations(ownerId);
  for (const op of remaining) {
    if (op.operationId === completedOpId) continue;
    const matchesEntity =
      op.entityLocalId === entityLocalId ||
      (newConvexId && op.entityLocalId === newConvexId) ||
      (newConvexId && resolveCloudId(op.convexId || op.entityLocalId) === newConvexId);

    if (matchesEntity || op.payload?.formLocalId === entityLocalId) {
      const nextOp = { ...op };
      if (matchesEntity) {
        if (newConvexId) {
          nextOp.convexId = newConvexId;
          nextOp.entityLocalId = newConvexId;
        }
        if (completedType === "create_form" || nextOp.baseRevision === fromRevision) {
          nextOp.baseRevision = toRevision;
        }
        if (mergedCloudRecord) {
          nextOp.payload = rebaseOpPayloadWithCloud(nextOp, mergedCloudRecord);
        }
      }
      if (op.payload?.formLocalId === entityLocalId && newConvexId) {
        nextOp.payload = {
          ...op.payload,
          formId: newConvexId,
          formLocalId: newConvexId,
        };
      }
      await putQueuedOperation(nextOp);
    }
  }
}

async function migrateLocalFormToCloud(
  ownerId,
  localId,
  cloudForm,
  completedOpId,
  opUpdatedAt = 0,
) {
  rememberCloudIdMapping(localId, cloudForm._id);
  const [existingLocal, existingCloud, queue] = await Promise.all([
    getLocalForm(localId),
    localId !== cloudForm._id ? getLocalForm(cloudForm._id) : null,
    listQueuedOperations(ownerId),
  ]);
  const currentLocal = existingCloud || existingLocal;
  const hasNewerQueuedOp = queue.some(
    (qOp) =>
      qOp.operationId !== completedOpId &&
      (qOp.entityLocalId === localId ||
        qOp.entityLocalId === cloudForm._id ||
        resolveCloudId(qOp.convexId || qOp.entityLocalId) === cloudForm._id),
  );
  const hasNewerLocalEdits =
    hasNewerQueuedOp ||
    (currentLocal?.dirty && (currentLocal.updatedAt || 0) > opUpdatedAt);

  if (localId !== cloudForm._id) {
    await deleteLocalForm(localId);
  }
  await saveLocalForm(
    hasNewerLocalEdits && currentLocal
      ? {
          ...currentLocal,
          _id: cloudForm._id,
          localId: cloudForm._id,
          ownerId,
          clientId: currentLocal.clientId || cloudForm.clientId || localId,
          revision: cloudForm.revision,
          cloudRevision: cloudForm.revision,
          dirty: true,
        }
      : {
          ...(currentLocal || {}),
          ...cloudForm,
          localId: cloudForm._id,
          ownerId,
          clientId: currentLocal?.clientId || cloudForm.clientId || localId,
          cloudRevision: cloudForm.revision,
          baseSnapshot: pickFormSnapshot(cloudForm),
          dirty: false,
          syncStatus: "synced",
        },
  );

  // Update any local responses pointing at localId
  const localResponses = await listLocalResponses(ownerId, localId);
  for (const resp of localResponses) {
    await saveLocalResponse({
      ...resp,
      formId: cloudForm._id,
      formLocalId: cloudForm._id,
    });
  }
}

async function migrateLocalResponseToCloud(
  ownerId,
  localId,
  cloudResponse,
  completedOpId,
  opUpdatedAt = 0,
) {
  rememberCloudIdMapping(localId, cloudResponse._id);
  const [existingLocal, existingCloud, queue] = await Promise.all([
    getLocalResponse(localId),
    localId !== cloudResponse._id ? getLocalResponse(cloudResponse._id) : null,
    listQueuedOperations(ownerId),
  ]);
  const currentLocal = existingCloud || existingLocal;
  const hasNewerQueuedOp = queue.some(
    (qOp) =>
      qOp.operationId !== completedOpId &&
      (qOp.entityLocalId === localId ||
        qOp.entityLocalId === cloudResponse._id ||
        resolveCloudId(qOp.convexId || qOp.entityLocalId) === cloudResponse._id),
  );
  const hasNewerLocalEdits =
    hasNewerQueuedOp ||
    (currentLocal?.dirty && (currentLocal.updatedAt || 0) > opUpdatedAt);

  if (localId !== cloudResponse._id) {
    await deleteLocalResponse(localId);
  }
  await saveLocalResponse(
    hasNewerLocalEdits && currentLocal
      ? {
          ...currentLocal,
          _id: cloudResponse._id,
          localId: cloudResponse._id,
          formId: cloudResponse.formId,
          formLocalId: cloudResponse.formId,
          ownerId,
          clientResponseId:
            currentLocal.clientResponseId ||
            cloudResponse.clientResponseId ||
            localId,
          revision: cloudResponse.revision,
          cloudRevision: cloudResponse.revision,
          dirty: true,
        }
      : {
          ...(currentLocal || {}),
          ...cloudResponse,
          localId: cloudResponse._id,
          formLocalId: cloudResponse.formId,
          ownerId,
          clientResponseId:
            currentLocal?.clientResponseId ||
            cloudResponse.clientResponseId ||
            localId,
          cloudRevision: cloudResponse.revision,
          baseSnapshot: pickResponseSnapshot(cloudResponse),
          dirty: false,
          syncStatus: "synced",
        },
  );
}

/**
 * Flush pending operations in FIFO order using the authenticated ConvexReactClient.
 * Stops early for an entity if a stale-revision conflict is returned.
 */
export async function flushSyncQueue({
  convex,
  ownerId,
  onConflict,
  onStatusChange,
  onEntitySynced,
}) {
  if (!convex || !ownerId) return { processed: 0, remaining: 0 };
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    onStatusChange?.("offline");
    return { processed: 0, remaining: (await listQueuedOperations(ownerId)).length };
  }

  const queue = await listQueuedOperations(ownerId);
  if (queue.length === 0) {
    onStatusChange?.("synced");
    return { processed: 0, remaining: 0 };
  }

  onStatusChange?.("syncing");
  let processed = 0;

  while (true) {
    const currentQueue = await listQueuedOperations(ownerId);
    const op = currentQueue[0];
    if (!op) break;

    inFlightOpIds.add(op.operationId);
    try {
      let result = null;
      const resolvedEntityId =
        resolveCloudId(op.convexId || op.entityLocalId);

      if (op.entityType === "create_form") {
        result = await convex.mutation(api.forms.createForm, {
          operationId: op.operationId,
          clientId: op.payload.clientId || op.entityLocalId,
          title: op.payload.title,
          description: op.payload.description,
          status: op.payload.status,
          sections: op.payload.sections,
          questions: op.payload.questions,
          settings: op.payload.settings,
        });
        if (result?.ok && result.form) {
          await migrateLocalFormToCloud(
            ownerId,
            op.entityLocalId,
            result.form,
            op.operationId,
            op.updatedAt || op.createdAt,
          );
          await advanceSubsequentBaseRevisions(
            ownerId,
            op.entityLocalId,
            op.baseRevision,
            result.form.revision,
            result.form._id,
            op.operationId,
            "create_form",
          );
          await deleteQueuedOperation(op.operationId);
          await appendActionHistory(ownerId, {
            kind: "sync",
            label: `Synced new form "${result.form.title}"`,
            detail: `Revision v${result.form.revision}`,
          });
          onEntitySynced?.({
            entityType: "form",
            oldLocalId: op.entityLocalId,
            record: result.form,
          });
          processed += 1;
        }
      } else if (op.entityType === "update_form") {
        if (isLocalOnlyId(resolvedEntityId)) {
          break;
        }
        const preferLatest =
          op.queuedOffline === false &&
          (typeof navigator === "undefined" || navigator.onLine !== false);
        result = await convex.mutation(api.forms.updateForm, {
          formId: resolvedEntityId,
          operationId: op.operationId,
          baseRevision: op.baseRevision,
          title: op.payload.title,
          description: op.payload.description,
          status: op.payload.status,
          sections: op.payload.sections,
          questions: op.payload.questions,
          settings: op.payload.settings,
          changedFields: op.payload.changedFields,
          preferLatest,
        });
        if (result?.ok && result.form) {
          const wasMerged = result.status === "merged";
          await migrateLocalFormToCloud(
            ownerId,
            op.entityLocalId,
            result.form,
            op.operationId,
            op.updatedAt || op.createdAt,
          );
          await advanceSubsequentBaseRevisions(
            ownerId,
            op.entityLocalId,
            op.baseRevision,
            result.form.revision,
            result.form._id,
            op.operationId,
            "update_form",
            wasMerged ? result.form : null,
          );
          await deleteQueuedOperation(op.operationId);
          await appendActionHistory(ownerId, {
            kind: "sync",
            label: wasMerged
              ? `Auto-merged changes in "${result.form.title}"`
              : `Synced form "${result.form.title}"`,
            detail: wasMerged
              ? `v${result.form.revision} · Merged ${result.mergedFields?.length || 1} field(s) alongside newer cloud edits`
              : `v${result.form.revision}${result.status === "deduplicated" ? " (idempotent retry)" : ""}`,
          });
          onEntitySynced?.({
            entityType: "form",
            oldLocalId: op.entityLocalId,
            record: result.form,
            merged: wasMerged,
            mergedFields: result.mergedFields || [],
          });
          processed += 1;
        } else if (result?.status === "conflict") {
          await appendActionHistory(ownerId, {
            kind: "conflict",
            label: `Conflict on "${op.payload.title}"`,
            detail: `Device base v${op.baseRevision} vs cloud v${result.serverRevision}`,
          });
          onConflict?.({
            entityType: "form",
            entityLocalId: op.entityLocalId,
            convexId: resolvedEntityId,
            operationId: op.operationId,
            baseRevision: op.baseRevision,
            serverRevision: result.serverRevision,
            localSnapshot: op.payload,
            serverVersion: result.serverVersion,
            conflictingFields: result.conflictingFields || [],
          });
          onStatusChange?.("conflict");
          return {
            processed,
            remaining: (await listQueuedOperations(ownerId)).length,
            conflict: true,
          };
        }
      } else if (op.entityType === "save_settings") {
        if (isLocalOnlyId(resolvedEntityId)) {
          break;
        }
        const preferLatest =
          op.queuedOffline === false &&
          (typeof navigator === "undefined" || navigator.onLine !== false);
        result = await convex.mutation(api.forms.saveFormSettings, {
          formId: resolvedEntityId,
          operationId: op.operationId,
          baseRevision: op.baseRevision,
          settings: op.payload.settings,
          status: op.payload.status,
          preferLatest,
        });
        if (result?.ok && result.form) {
          const wasMerged = result.status === "merged";
          await migrateLocalFormToCloud(
            ownerId,
            op.entityLocalId,
            result.form,
            op.operationId,
            op.updatedAt || op.createdAt,
          );
          await advanceSubsequentBaseRevisions(
            ownerId,
            op.entityLocalId,
            op.baseRevision,
            result.form.revision,
            result.form._id,
            op.operationId,
            "save_settings",
            wasMerged ? result.form : null,
          );
          await deleteQueuedOperation(op.operationId);
          await appendActionHistory(ownerId, {
            kind: "sync",
            label: wasMerged
              ? `Auto-merged settings for "${result.form.title}"`
              : `Synced settings for "${result.form.title}"`,
            detail: `v${result.form.revision}`,
          });
          onEntitySynced?.({
            entityType: "form",
            oldLocalId: op.entityLocalId,
            record: result.form,
            merged: wasMerged,
            mergedFields: result.mergedFields || [],
          });
          processed += 1;
        } else if (result?.status === "conflict") {
          const localForm = await getLocalForm(op.entityLocalId);
          onConflict?.({
            entityType: "form",
            entityLocalId: op.entityLocalId,
            convexId: resolvedEntityId,
            operationId: op.operationId,
            baseRevision: op.baseRevision,
            serverRevision: result.serverRevision,
            localSnapshot: {
              ...(localForm || result.serverVersion),
              settings: op.payload.settings,
              status: op.payload.status || localForm?.status || "draft",
            },
            serverVersion: result.serverVersion,
            conflictingFields: result.conflictingFields || [],
          });
          onStatusChange?.("conflict");
          return {
            processed,
            remaining: (await listQueuedOperations(ownerId)).length,
            conflict: true,
          };
        }
      } else if (op.entityType === "delete_form") {
        if (isLocalOnlyId(resolvedEntityId)) {
          await deleteQueuedOperation(op.operationId);
          processed += 1;
        } else {
          result = await convex.mutation(api.forms.deleteForm, {
            formId: resolvedEntityId,
            operationId: op.operationId,
          });
          if (result?.ok) {
            await deleteQueuedOperation(op.operationId);
            await appendActionHistory(ownerId, {
              kind: "sync",
              label: `Deleted form "${op.payload?.title || "Untitled Form"}"`,
              detail:
                result.status === "already_deleted"
                  ? "Already removed on Convex"
                  : "Removed from Convex",
            });
            onEntitySynced?.({
              entityType: "form_deleted",
              oldLocalId: op.entityLocalId,
            });
            processed += 1;
          }
        }
      } else if (
        op.entityType === "save_response_draft" ||
        op.entityType === "submit_response"
      ) {
        const resolvedFormId = resolveCloudId(
          op.payload.formId || op.payload.formLocalId,
        );
        if (!resolvedFormId || isLocalOnlyId(resolvedFormId)) {
          break;
        }
        const resolvedRespId =
          op.convexId && !isLocalOnlyId(op.convexId)
            ? op.convexId
            : !isLocalOnlyId(resolveCloudId(op.entityLocalId))
              ? resolveCloudId(op.entityLocalId)
              : undefined;

        const mutationFn =
          op.entityType === "submit_response"
            ? api.responses.submitResponse
            : api.responses.saveResponseDraft;

        const preferLatest =
          op.queuedOffline === false &&
          (typeof navigator === "undefined" || navigator.onLine !== false);
        result = await convex.mutation(mutationFn, {
          formId: resolvedFormId,
          responseId: resolvedRespId,
          clientResponseId: op.payload.clientResponseId || op.entityLocalId,
          operationId: op.operationId,
          baseRevision: op.baseRevision,
          respondentEmail: op.payload.respondentEmail || undefined,
          answers: op.payload.answers || {},
          currentSectionIndex: op.payload.currentSectionIndex ?? 0,
          activeQuestionId: op.payload.activeQuestionId || undefined,
          changedFields: op.payload.changedFields,
          preferLatest,
        });

        if (result?.ok && result.response) {
          const wasMerged = result.status === "merged";
          await migrateLocalResponseToCloud(
            ownerId,
            op.entityLocalId,
            result.response,
            op.operationId,
            op.updatedAt || op.createdAt,
          );
          await advanceSubsequentBaseRevisions(
            ownerId,
            op.entityLocalId,
            op.baseRevision,
            result.response.revision,
            result.response._id,
            op.operationId,
            op.entityType,
            wasMerged ? result.response : null,
          );
          await deleteQueuedOperation(op.operationId);
          await appendActionHistory(ownerId, {
            kind: "sync",
            label: wasMerged
              ? "Auto-merged response answers on Convex"
              : op.entityType === "submit_response"
                ? "Submitted response synced to Convex"
                : "Draft response synced to Convex",
            detail: wasMerged
              ? `v${result.response.revision} · Merged ${result.mergedFields?.length || 1} answer(s) without overwriting other questions`
              : `v${result.response.revision}`,
          });
          onEntitySynced?.({
            entityType: "response",
            oldLocalId: op.entityLocalId,
            record: result.response,
            merged: wasMerged,
            mergedFields: result.mergedFields || [],
          });
          processed += 1;
        } else if (result?.status === "conflict") {
          await appendActionHistory(ownerId, {
            kind: "conflict",
            label: "Conflict on response draft",
            detail: `Device base v${op.baseRevision} vs cloud v${result.serverRevision}`,
          });
          onConflict?.({
            entityType: "response",
            entityLocalId: op.entityLocalId,
            convexId: resolvedRespId || null,
            operationId: op.operationId,
            baseRevision: op.baseRevision,
            serverRevision: result.serverRevision,
            localSnapshot: op.payload,
            serverVersion: result.serverVersion,
            conflictingFields: result.conflictingFields || [],
          });
          onStatusChange?.("conflict");
          return {
            processed,
            remaining: (await listQueuedOperations(ownerId)).length,
            conflict: true,
          };
        }
      }
    } catch (error) {
      const errMsg = String(error?.message || "");
      const isPermanentMissing =
        errMsg.includes("Form not found") ||
        errMsg.includes("Response access denied") ||
        errMsg.includes("Response form mismatch");

      if (isPermanentMissing) {
        await deleteQueuedOperation(op.operationId);
        await appendActionHistory(ownerId, {
          kind: "sync",
          label: `Skipped stale queued action (${op.entityType})`,
          detail: errMsg,
        });
        continue;
      }

      await putQueuedOperation({
        ...op,
        retryCount: (op.retryCount || 0) + 1,
        lastError: errMsg || "Sync failed",
        updatedAt: Date.now(),
      });
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        onStatusChange?.("offline");
      } else {
        onStatusChange?.("error");
      }
      return {
        processed,
        remaining: (await listQueuedOperations(ownerId)).length,
        error,
      };
    } finally {
      inFlightOpIds.delete(op.operationId);
    }
  }

  const remaining = (await listQueuedOperations(ownerId)).length;
  onStatusChange?.(remaining > 0 ? "saved-local" : "synced");
  return { processed, remaining };
}

/**
 * Resolve a stale-revision conflict in one of three explicit ways.
 */
export async function resolveSyncConflict({
  convex,
  ownerId,
  conflict,
  choice,
}) {
  const queue = await listQueuedOperations(ownerId);
  const matchingOps = queue.filter(
    (op) =>
      op.entityLocalId === conflict.entityLocalId ||
      op.operationId === conflict.operationId,
  );

  if (choice === "use-cloud") {
    for (const op of matchingOps) {
      await deleteQueuedOperation(op.operationId);
    }
    if (conflict.entityType === "form") {
      await saveLocalForm({
        ...conflict.serverVersion,
        localId: conflict.serverVersion._id,
        ownerId,
        cloudRevision: conflict.serverVersion.revision,
        dirty: false,
        syncStatus: "synced",
      });
    } else {
      await saveLocalResponse({
        ...conflict.serverVersion,
        localId: conflict.serverVersion._id,
        formLocalId: conflict.serverVersion.formId,
        ownerId,
        cloudRevision: conflict.serverVersion.revision,
        dirty: false,
        syncStatus: "synced",
      });
    }
    await appendActionHistory(ownerId, {
      kind: "resolve",
      label: "Resolved conflict using cloud version",
      detail: `Adopted v${conflict.serverVersion.revision}`,
    });
    return { resolved: true, adopted: conflict.serverVersion };
  }

  if (choice === "keep-local") {
    for (const op of matchingOps) {
      await deleteQueuedOperation(op.operationId);
    }
    if (conflict.entityType === "form") {
      const localCopy = {
        ...conflict.serverVersion,
        ...conflict.localSnapshot,
        _id: conflict.convexId || conflict.serverVersion._id,
        localId: conflict.convexId || conflict.serverVersion._id,
        ownerId,
        revision: conflict.serverRevision,
        cloudRevision: conflict.serverRevision,
        updatedAt: Date.now(),
        dirty: true,
      };
      await saveLocalForm(localCopy);
      await enqueueSyncOperation({
        ownerId,
        entityType: "update_form",
        entityLocalId: localCopy.localId,
        convexId: localCopy._id,
        baseRevision: conflict.serverRevision,
        payload: {
          title: localCopy.title,
          description: localCopy.description,
          status: localCopy.status,
          sections: localCopy.sections,
          questions: localCopy.questions,
          settings: localCopy.settings,
        },
        label: `Kept device version of "${localCopy.title}"`,
      });
    } else {
      const localResp = {
        ...conflict.serverVersion,
        ...conflict.localSnapshot,
        _id: conflict.convexId || conflict.serverVersion._id,
        localId: conflict.convexId || conflict.serverVersion._id,
        formLocalId: conflict.serverVersion.formId,
        ownerId,
        revision: conflict.serverRevision,
        cloudRevision: conflict.serverRevision,
        updatedAt: Date.now(),
        dirty: true,
      };
      await saveLocalResponse(localResp);
      await enqueueSyncOperation({
        ownerId,
        entityType:
          localResp.status === "submitted"
            ? "submit_response"
            : "save_response_draft",
        entityLocalId: localResp.localId,
        convexId: localResp._id,
        baseRevision: conflict.serverRevision,
        payload: {
          formId: localResp.formId,
          formLocalId: localResp.formId,
          clientResponseId: localResp.clientResponseId || localResp.localId,
          respondentEmail: localResp.respondentEmail,
          answers: localResp.answers,
          currentSectionIndex: localResp.currentSectionIndex,
          activeQuestionId: localResp.activeQuestionId,
        },
        label: "Kept device response draft",
      });
    }
    await appendActionHistory(ownerId, {
      kind: "resolve",
      label: "Resolved conflict keeping this device's version",
      detail: `Rebased onto cloud v${conflict.serverRevision}`,
    });
    return { resolved: true, flushed: await flushSyncQueue({ convex, ownerId }) };
  }

  // choice === "save-both"
  for (const op of matchingOps) {
    await deleteQueuedOperation(op.operationId);
  }

  if (conflict.entityType === "form") {
    // 1. Preserve cloud version untouched in local cache
    await saveLocalForm({
      ...conflict.serverVersion,
      localId: conflict.serverVersion._id,
      ownerId,
      cloudRevision: conflict.serverVersion.revision,
      dirty: false,
      syncStatus: "synced",
    });

    // 2. Save local version as a brand-new separate form copy
    const copyLocalId = createId("local-form");
    const copyTitle = `${conflict.localSnapshot.title || "Untitled Form"} (Device Copy)`;
    const copyForm = {
      localId: copyLocalId,
      clientId: copyLocalId,
      ownerId,
      title: copyTitle,
      description: conflict.localSnapshot.description || "",
      status: conflict.localSnapshot.status || "draft",
      sections: conflict.localSnapshot.sections || conflict.serverVersion.sections,
      questions: conflict.localSnapshot.questions || conflict.serverVersion.questions,
      settings: conflict.localSnapshot.settings || conflict.serverVersion.settings,
      revision: 1,
      cloudRevision: 0,
      updatedAt: Date.now(),
      dirty: true,
      syncStatus: "saved-local",
    };
    await saveLocalForm(copyForm);
    await enqueueSyncOperation({
      ownerId,
      entityType: "create_form",
      entityLocalId: copyLocalId,
      convexId: null,
      baseRevision: 0,
      payload: {
        clientId: copyLocalId,
        title: copyForm.title,
        description: copyForm.description,
        status: copyForm.status,
        sections: copyForm.sections,
        questions: copyForm.questions,
        settings: copyForm.settings,
      },
      label: `Saved separate copy "${copyTitle}"`,
    });
    await appendActionHistory(ownerId, {
      kind: "resolve",
      label: "Saved both versions as separate forms",
      detail: `Kept cloud v${conflict.serverVersion.revision} + created "${copyTitle}"`,
    });
    return {
      resolved: true,
      copyLocalId,
      flushed: await flushSyncQueue({ convex, ownerId }),
    };
  }

  // Response "save-both": keep cloud response & create new draft copy
  await saveLocalResponse({
    ...conflict.serverVersion,
    localId: conflict.serverVersion._id,
    formLocalId: conflict.serverVersion.formId,
    ownerId,
    cloudRevision: conflict.serverVersion.revision,
    dirty: false,
    syncStatus: "synced",
  });
  const copyRespId = createId("local-resp");
  const copyResp = {
    localId: copyRespId,
    clientResponseId: copyRespId,
    formId: conflict.serverVersion.formId,
    formLocalId: conflict.serverVersion.formId,
    ownerId,
    respondentEmail: conflict.localSnapshot.respondentEmail,
    answers: conflict.localSnapshot.answers || {},
    currentSectionIndex: conflict.localSnapshot.currentSectionIndex ?? 0,
    activeQuestionId: conflict.localSnapshot.activeQuestionId,
    status: "draft",
    revision: 1,
    cloudRevision: 0,
    startedAt: Date.now(),
    updatedAt: Date.now(),
    dirty: true,
  };
  await saveLocalResponse(copyResp);
  await enqueueSyncOperation({
    ownerId,
    entityType: "save_response_draft",
    entityLocalId: copyRespId,
    convexId: null,
    baseRevision: 0,
    payload: {
      formId: copyResp.formId,
      formLocalId: copyResp.formLocalId,
      clientResponseId: copyRespId,
      respondentEmail: copyResp.respondentEmail,
      answers: copyResp.answers,
      currentSectionIndex: copyResp.currentSectionIndex,
      activeQuestionId: copyResp.activeQuestionId,
    },
    label: "Saved both response drafts separately",
  });
  return {
    resolved: true,
    copyRespId,
    flushed: await flushSyncQueue({ convex, ownerId }),
  };
}

export async function queueDeleteForm({ ownerId, form }) {
  if (!ownerId || !form) return;
  const targetLocalId = form.localId || form._id;
  const resolvedCloud = resolveCloudId(form._id || form.localId);

  // Remove form and its responses from local IndexedDB immediately
  await deleteLocalForm(targetLocalId);
  if (resolvedCloud && resolvedCloud !== targetLocalId) {
    await deleteLocalForm(resolvedCloud);
  }

  const localResponses = await listLocalResponses(ownerId, targetLocalId);
  for (const resp of localResponses) {
    await deleteLocalResponse(resp.localId);
  }

  // Cancel any pending operations targeting this form or its responses
  const queue = await listQueuedOperations(ownerId);
  for (const op of queue) {
    const opTarget = resolveCloudId(op.convexId || op.entityLocalId);
    const opFormTarget = resolveCloudId(
      op.payload?.formId || op.payload?.formLocalId,
    );
    if (
      op.entityLocalId === targetLocalId ||
      opTarget === resolvedCloud ||
      opFormTarget === resolvedCloud ||
      op.payload?.formLocalId === targetLocalId
    ) {
      await deleteQueuedOperation(op.operationId);
    }
  }

  if (resolvedCloud && !isLocalOnlyId(resolvedCloud)) {
    await enqueueSyncOperation({
      ownerId,
      entityType: "delete_form",
      entityLocalId: targetLocalId,
      convexId: resolvedCloud,
      baseRevision: form.cloudRevision ?? form.revision ?? 1,
      payload: { title: form.title || "Untitled Form" },
      label: `Queued delete for "${form.title || "Untitled Form"}"`,
    });
  } else {
    await appendActionHistory(ownerId, {
      kind: "local",
      label: `Deleted unsynced form "${form.title || "Untitled Form"}"`,
      detail: "Removed locally before cloud sync",
    });
  }
}

export async function listCachedForms(ownerId) {
  return listLocalForms(ownerId);
}

